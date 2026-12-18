import { setImmediate } from "node:timers/promises";
import { describe, expect, it } from "vitest";
import { buildTopicBank } from "./bank.ts";
import { type Behaviour, questionScript } from "./fixtures/script.ts";
import { BRIEF, metered, NO_BROWSER, POOL, requestedLabels, TOPIC } from "./fixtures/topic.ts";
import { lessonChecks } from "./in-lesson.ts";
import { questionRow } from "./store-input.ts";

function made(behaviour: Behaviour = {}) {
  return metered(questionScript(behaviour));
}

const input = { brief: BRIEF, topic: TOPIC, pool: POOL, runCode: NO_BROWSER };

describe("buildTopicBank", () => {
  it("identifies the comparison separately from the eligible distractors", async () => {
    const run = made();
    const bank = await buildTopicBank(input, run.flat);
    const questions = run.asked
      .filter((request) => request.label.startsWith("question writer"))
      .map((request) => request.user)
      .join("\n");
    expect(questions).toContain("Comparison only");
    expect(questions).toContain("Use only the listed p labels");
    expect(questions).not.toMatch(/\bo\d+ \(the nearest/u);
    expect(bank.dropped).toEqual([]);
    const archive = made();
    await buildTopicBank({ ...input, brief: { ...BRIEF, sourceLayout: "combined" } }, archive.flat);
    expect(
      archive.asked.some((request) => request.user.includes("Wrong-answer sources and contrast")),
    ).toBe(true);
  });

  it("writes every planned form, tags atoms, and keeps only questions another company solved", async () => {
    const run = made();
    const bank = await buildTopicBank(input, run.flat);
    expect(bank.noPractice).toBe(false);
    expect(bank.dropped).toEqual([]);
    expect(bank.questions.length).toBe(bank.plan.items.length);
    const choice = bank.questions.find((entry) => entry.draft.type === "choice");
    if (choice?.draft.type !== "choice") throw new Error("no choice question");
    expect(choice.draft.options.length).toBeGreaterThanOrEqual(2);
    expect(choice.draft.options.filter((option) => option.whyWrong === null)).toHaveLength(1);
    expect(choice.draft.options.some((option) => option.sourceAtomId === "mis")).toBe(true);
    expect(choice.checkedBy).toBe("stand-in");
    expect(choice.madeBy).toBe("anthropic");
    expect(bank.questions.every((entry) => entry.draft.plan.atomIds.length > 0)).toBe(true);
  });

  it("embeds each distinct draft once across batches and solver retries", async () => {
    const { flat } = made({ basis: "wording" });
    const sent: string[] = [];
    const bank = await buildTopicBank(input, {
      ...flat,
      embed: async (texts) => {
        sent.push(...texts);
        return flat.embed(texts);
      },
    });
    expect(bank.questions).toHaveLength(bank.plan.items.length);
    expect(bank.giveawayRisk).toBeGreaterThan(0);
    expect(new Set(sent).size).toBe(bank.questions.length);
    expect(sent).toHaveLength(bank.questions.length);
  });

  it("fills free solver slots while an earlier answer is pending and preserves plan order", async () => {
    const { flat } = made();
    let started = 0;
    let active = 0;
    let peak = 0;
    let beforeFirst = 0;
    const bank = await buildTopicBank(input, {
      ...flat,
      llm: async (request) => {
        if (!request.label.startsWith("question solver (atoms,")) return flat.llm(request);
        active += 1;
        peak = Math.max(peak, active);
        started += 1;
        if (started === 1) {
          await setImmediate();
          beforeFirst = started;
        }
        try {
          return await flat.llm(request);
        } finally {
          active -= 1;
        }
      },
    });
    expect(peak).toBe(5);
    expect(beforeFirst).toBeGreaterThan(peak);
    expect(bank.questions.map(({ draft }) => draft.plan.id)).toEqual(
      bank.plan.items.map((item) => item.id),
    );
  });

  it("propagates provider outages after the other pending solves settle", async () => {
    const { flat } = made();
    const outage = new Error("solver unavailable");
    let active = 0;
    const pending = buildTopicBank(input, {
      ...flat,
      llm: async (request) => {
        if (!request.label.startsWith("question solver (atoms,")) return flat.llm(request);
        if (request.label.endsWith("recall:def)")) throw outage;
        active += 1;
        await setImmediate();
        active -= 1;
        return flat.llm(request);
      },
    });
    await expect(pending).rejects.toBe(outage);
    expect(active).toBe(0);
  });

  it("compares a rewrite with earlier accepted questions even across batches", async () => {
    const { flat } = made();
    const bank = await buildTopicBank(input, {
      ...flat,
      embed: async (texts) =>
        texts.map((text) => {
          const label = /topicq(\d+)\b/.exec(text)?.[1];
          const id = label === "11" ? 1 : Number(label ?? 0);
          return Array.from({ length: 20 }, (_, index) => Number(index === id));
        }),
    });
    expect(bank.dropped).toEqual([
      expect.objectContaining({
        itemId: bank.plan.items[10]?.id,
        reason: "another item already tests nearly identical wording",
      }),
    ]);
    expect(bank.questions).toHaveLength(bank.plan.items.length - 1);
  });

  it("computes the number key by code and drops a variant it cannot compute", async () => {
    const bank = await buildTopicBank(input, made().flat);
    const number = bank.questions.find((entry) => entry.draft.type === "number");
    if (number?.draft.type !== "number") throw new Error("no number question");
    expect(number.draft.numberKey.variants.map((variant) => variant.key)).toEqual([0.25, 0.25]);
    expect(number.draft.stem).toBe(
      "A place has 3 deaths among 12 people. What is the yearly rate?",
    );
  });

  it("sends a failed question back once with the objection and then keeps the rewrite", async () => {
    const run = made({ badWriteOnce: new Set(["q1"]) });
    const bank = await buildTopicBank(input, run.flat);
    expect(bank.dropped).toEqual([]);
    expect(bank.questions.length).toBe(bank.plan.items.length);
    const second = run.asked
      .filter((request) => request.label.startsWith("question writer"))
      .at(-1);
    expect(second?.user).toMatch(/not a listed source/);
  });

  it.each(["refusal", "malformed answer"])(
    "limits a %s from the solver to the affected question",
    async (failure) => {
      const reply = questionScript();
      const run = metered((request, asked) => {
        if (request.label === "question solver (atoms, recall:def)")
          return failure === "refusal" ? { stopReason: "refusal" } : { text: "invalid" };
        return reply(request, asked);
      });
      const bank = await buildTopicBank(input, run.flat);
      expect(bank.dropped.map((entry) => entry.itemId)).toEqual(["recall:def"]);
      expect(bank.questions).toHaveLength(bank.plan.items.length - 1);
      const writes = run.asked.filter((request) => request.label.startsWith("question writer"));
      expect(writes.map(requestedLabels).at(-1)).toEqual([{ label: "q1", type: "choice" }]);
    },
  );

  it("keeps verified questions when the code task writer declines", async () => {
    const reply = questionScript();
    const run = metered((request, asked) =>
      request.label.startsWith("code task writer")
        ? { stopReason: "refusal" }
        : reply(request, asked),
    );
    const topic = {
      ...TOPIC,
      atoms: TOPIC.atoms
        .filter((atom) => atom.id === "def" || atom.id === "mis")
        .map((atom) =>
          atom.id === "def"
            ? { ...atom, notation: { format: "code" as const, text: "<p>Hi</p>" } }
            : atom,
        ),
    };
    const bank = await buildTopicBank({ ...input, topic }, run.flat);
    expect(bank.dropped.map((item) => item.itemId)).toEqual(["code:def"]);
    expect(bank.questions).toHaveLength(bank.plan.items.length - 1);
    expect(run.asked.filter((request) => request.label.startsWith("question writer"))).toHaveLength(
      1,
    );
  });

  it("drops a question that fails twice and reports the atom, never inventing a question", async () => {
    const run = made({ solverPicks: () => "Z" });
    const bank = await buildTopicBank(input, run.flat);
    expect(bank.questions.filter((entry) => entry.draft.type === "choice")).toEqual([]);
    expect(bank.dropped.length).toBeGreaterThan(0);
    expect(bank.dropped[0]?.reason).toMatch(/solver chose/);
    expect(bank.unquestioned).toContain("dis");
    expect(bank.singleForm).toContain("def");
  });

  it("uses a clue detected by the evidence reader even when the wording reader missed it", async () => {
    const regular = questionScript();
    const clue = "Only one answer matches the gender of the article.";
    const flagged = questionScript({ basis: "wording", note: clue });
    const run = metered((request, asked) =>
      request.label === "question solver (atoms, recall:def)"
        ? flagged(request, asked)
        : regular(request, asked),
    );
    const bank = await buildTopicBank(
      { ...input, brief: { ...BRIEF, narration: "A short lesson." } },
      run.flat,
    );
    const flags = bank.questions.filter((entry) => entry.giveawayRisk);
    expect(flags.map((entry) => entry.draft.plan.id)).toEqual(["recall:def"]);
    expect(run.asked.some((request) => request.user.includes(clue))).toBe(true);
    expect(
      run.asked.some((request) => request.label === "question solver (no atoms, recall:def)"),
    ).toBe(true);
  });

  it("rewrites a question a solver with no atoms could answer from its wording, then keeps it flagged", async () => {
    const run = made({
      basis: "wording",
      note: `Only one option shares the stem's verb. ${"x".repeat(600)}`,
    });
    const bank = await buildTopicBank(
      { ...input, brief: { ...BRIEF, narration: "A short lesson." } },
      run.flat,
    );
    expect(bank.dropped).toEqual([]);
    expect(bank.giveawayRisk).toBeGreaterThan(0);
    expect(bank.questions.some((entry) => entry.giveawayRisk)).toBe(true);
    const writes = run.asked.filter((request) => request.label.startsWith("question writer"));
    expect(writes.at(-1)?.user).toMatch(/gives itself away/);
    expect(writes.at(-1)?.user).toContain("Only one option shares the stem's verb.");
    expect(writes.at(-1)?.user).not.toContain("x".repeat(501));
  });

  it("reports no practice for a topic with nothing to test", async () => {
    const bank = await buildTopicBank(
      {
        ...input,
        topic: { ...TOPIC, atoms: TOPIC.atoms.filter((a) => a.kind === "misconception") },
      },
      made().flat,
    );
    expect(bank).toMatchObject({ noPractice: true, questions: [], unquestioned: [] });
  });

  it("persists choices, the answer key and distractor feedback in the question row", async () => {
    const bank = await buildTopicBank(input, made().flat);
    const rows = bank.questions.map(questionRow);
    const choice = rows.find((row) => row.type === "choice");
    expect(Array.isArray(choice?.options)).toBe(true);
    expect(typeof choice?.key).toBe("string");
    expect(choice?.inputsFingerprint).toMatch(/^[0-9a-f]{64}$/);
    const written = rows.find((row) => row.type === "written");
    expect(written?.rubric).toEqual(
      expect.arrayContaining([expect.objectContaining({ atomId: "def" })]),
    );
    const number = rows.find((row) => row.type === "number");
    expect(number?.key).toMatchObject({ formula: "d / p" });
  });

  it("writes fewer options when wrong-answer sources are scarce, and names the misconception behind each", async () => {
    const scarce = {
      ...input,
      topic: { ...TOPIC, atoms: TOPIC.atoms.filter((a) => a.id === "fact" || a.id === "mis") },
      pool: [],
    };
    const bank = await buildTopicBank(scarce, made().flat);
    const rows = bank.questions.map(questionRow);
    const recall = rows.find((row) => row.form === "recall");
    expect(recall?.options).toHaveLength(2);
    expect(recall?.options).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ whyWrong: null, sourceAtomId: null }),
        expect.objectContaining({ whyWrong: expect.any(String), sourceAtomId: "mis" }),
      ]),
    );
  });

  it("offers one in-lesson check per topic, preferring an application question", async () => {
    const bank = await buildTopicBank(input, made().flat);
    const checks = lessonChecks([{ topicId: TOPIC.id, bank }]);
    expect(checks).toHaveLength(1);
    expect(checks[0]).toMatchObject({ topicId: TOPIC.id, form: "application" });
    const empty = await buildTopicBank(input, made({ solverPicks: () => "Z" }).flat);
    expect(lessonChecks([{ topicId: TOPIC.id, bank: empty }])).toEqual([]);
  });
});
