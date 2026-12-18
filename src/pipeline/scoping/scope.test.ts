import { describe, expect, it } from "vitest";
import { scriptedDeps } from "../atoms/fixtures/scripted.ts";
import { withContentLanguage } from "../language.ts";
import { probeAnchors } from "./anchors.ts";
import {
  atomBriefOf,
  COMPLETE_REPLY,
  REFUSED_REPLY,
  scopeCourse,
  scopeWithoutPerson,
  UNCLEAR_REPLY,
} from "./scope.ts";

const classified = {
  kind: "interest",
  unclear: false,
  freshness: "stable",
  subjects: ["vaccines"],
  requestLanguage: "en",
  needs: [],
};
const scoped = {
  goal: "After this course I can explain how vaccines train immunity",
  anchor: null,
  audience: "High-school students",
  startsFrom: "basic biology",
  depth: "working",
  inScope: ["antigens"],
  outOfScope: ["MHC"],
  deadline: null,
  role: "learner",
  evidence: "explain a booster",
  missing: ["role"],
  question: "Are you the student?",
  choices: ["Yes", "No"],
};
const outline = {
  title: "How Vaccines Work",
  units: [
    {
      title: "Immunity",
      topics: [
        { name: "Antigens", anchor: "p1" },
        { name: "Memory", anchor: null },
      ],
    },
  ],
};

function deps(classify: object, question: string | null = scoped.question) {
  return scriptedDeps((request) => {
    if (request.label === "classifier") return { record: classify };
    if (request.label === "scoper") return { record: { ...scoped, question } };
    return { record: outline };
  });
}

const search = async () => [
  {
    url: "https://example.org/syllabus",
    title: "Syllabus",
    text: "Unit 1 Antigens. Unit 2 Memory.",
  },
];

describe("scopeCourse", () => {
  it("keeps the original request language independent of instruction and anchor searches", async () => {
    const queries: string[] = [];
    const original = deps(classified, null);
    const draft = await withContentLanguage("es", () =>
      scopeCourse("Reading maps", [], {
        meter: original.metered,
        search: async (query) => {
          queries.push(query);
          return [];
        },
      }),
    );
    expect(queries).toEqual(["Reading maps programa oficial o temario del curso"]);
    expect(draft.brief).toMatchObject({ requestLanguage: "en", language: "es" });
    expect(draft.message).toContain("esquema del curso");
    const other = deps({ ...classified, requestLanguage: "es" }, null);
    const english = await scopeCourse("Leer mapas", [], { meter: other.metered });
    expect(english.brief).toMatchObject({ requestLanguage: "es", language: "en" });
    expect(english.message).toBe(COMPLETE_REPLY);
  });

  it("localizes early stopping messages for Spanish lessons", async () => {
    await withContentLanguage("es", async () => {
      const unclear = deps({ ...classified, unclear: true });
      const refused = scriptedDeps(() => ({ stopReason: "refusal" }));
      expect((await scopeCourse("?", [], { meter: unclear.metered })).message).toContain("¿Qué");
      expect((await scopeCourse("x", [], { meter: refused.metered })).message).toContain(
        "reformular",
      );
    });
  });

  it("classifies, probes for anchors and asks the one question that matters, with no outline yet", async () => {
    const { metered, asked } = deps(classified);
    const draft = await scopeCourse("vaccines for high school", [], { meter: metered, search });
    expect(asked.map((r) => r.label)).toEqual(["classifier", "scoper"]);
    expect(asked[1]?.user).toContain("Unit 1 Antigens");
    expect(draft.status).toBe("asking");
    expect(draft.message).toBe("Are you the student?");
    expect(draft.choices).toEqual(["Yes", "No"]);
    expect(draft.brief?.goalKind).toBe("interest");
    expect(draft.anchors.map((a) => a.label)).toEqual(["p1"]);
    expect(draft.probe).toBe("found");
    expect([draft.outline, draft.estimate, draft.title]).toEqual([[], null, null]);
  });

  it("reuses the first turn's classification and anchors, then drafts the outline and estimate", async () => {
    const first = deps(classified);
    const asking = await scopeCourse("vaccines", [], { meter: first.metered, search });
    const { metered, asked } = deps(classified, null);
    const known = asking.classification
      ? { classification: asking.classification, anchors: asking.anchors }
      : undefined;
    const draft = await scopeCourse(
      "vaccines",
      [
        { role: "assistant", text: asking.message },
        { role: "user", text: "Yes" },
      ],
      { meter: metered },
      known,
    );
    expect(asked.map((r) => r.label)).toEqual(["scoper", "outliner"]);
    expect(asked[0]?.user).toContain("Unit 1 Antigens");
    expect(draft.status).toBe("complete");
    expect(draft.message).toBe(COMPLETE_REPLY);
    expect(draft.title).toBe("How Vaccines Work");
    expect(draft.estimate?.topics).toEqual({ low: 1, high: 3 });
    const brief = draft.brief ? atomBriefOf(draft.brief, draft.outline) : null;
    expect(brief?.objectives.map((o) => [o.label, o.unit, o.name])).toEqual([
      ["o1", "Immunity", "Antigens"],
      ["o2", "Immunity", "Memory"],
    ]);
  });

  it("is complete when nothing important is missing, and carries the person's answers", async () => {
    const { metered, asked } = deps(classified, null);
    const draft = await scopeCourse("vaccines", [{ role: "user", text: "I am the student" }], {
      meter: metered,
    });
    expect(draft.status).toBe("complete");
    expect(asked.map((r) => r.label)).toEqual(["classifier", "scoper", "outliner"]);
    expect(asked[1]?.user).toContain("I am the student");
    expect(asked[1]?.user).toMatch(/^Person: ?$/m);
    expect(asked[1]?.user).toContain("No published outline was found.");
    expect(draft.probe).toBe("skipped");
  });

  it("keeps scoping questions free and checks the allowance before the outliner runs", async () => {
    const beforeOutline = async () => {
      throw new Error("Monthly outline limit");
    };
    const asking = deps(classified);
    expect(
      (await scopeCourse("vaccines", [], { meter: asking.metered, beforeOutline })).status,
    ).toBe("asking");
    const done = deps(classified, null);
    await expect(
      scopeCourse("vaccines", [], { meter: done.metered, beforeOutline }),
    ).rejects.toThrow("Monthly outline limit");
    expect(done.asked.map((request) => request.label)).toEqual(["classifier", "scoper"]);
  });

  it("refuses only when the provider declines, and sends an unclear goal back with examples", async () => {
    const refused = scriptedDeps(() => ({ stopReason: "refusal" }));
    expect((await scopeCourse("x", [], { meter: refused.metered })).message).toBe(REFUSED_REPLY);
    const unclear = deps({ ...classified, unclear: true });
    const draft = await scopeCourse("hmm", [], { meter: unclear.metered });
    expect(draft.status).toBe("unclear");
    expect(draft.message).toBe(UNCLEAR_REPLY);
    expect(unclear.asked).toHaveLength(1);
  });

  it.each(["scoper", "outliner"])("turns a %s refusal into a refusal draft", async (refuser) => {
    const { metered } = scriptedDeps((request) => {
      if (request.label === refuser) return { stopReason: "refusal" };
      return {
        record: request.label === "classifier" ? classified : { ...scoped, question: null },
      };
    });
    const draft = await scopeCourse("vaccines", [], { meter: metered });
    expect([draft.status, draft.message, draft.brief]).toEqual(["refused", REFUSED_REPLY, null]);
  });

  it("searches a public subject when a detailed learning goal exceeds the query budget", async () => {
    const queries: string[] = [];
    const probe = async (query: string) => {
      queries.push(query);
      return search();
    };
    const detail = "How does working memory guide the next step? ".repeat(8);
    const result = await probeAnchors(detail, probe, ["name@example.org", "working memory"]);
    expect(result.probe).toBe("found");
    expect((await probeAnchors(detail, probe, ["name@example.org", detail])).probe).toBe("skipped");
    expect(queries).toEqual(["working memory official syllabus or course outline"]);
  });

  it("starts without anchors when search fails or is not set up, and says which", async () => {
    const failing = async () => {
      throw new Error("search down");
    };
    expect(await probeAnchors("goal", failing)).toEqual({ anchors: [], probe: "failed" });
    expect(await probeAnchors("goal")).toEqual({ anchors: [], probe: "skipped" });
    expect(await probeAnchors("goal", async () => [])).toEqual({
      anchors: [],
      probe: "none_found",
    });
  });

  it.each([
    [{ units: [{ title: "Empty", topics: [] }] }, /no topics/],
    [{ units: [] }, /no units/],
  ])("rejects an empty outline or unit", async (empty, problem) => {
    const { metered } = scriptedDeps((request) =>
      request.label === "outliner"
        ? { record: { title: "T", ...empty } }
        : {
            record: request.label === "classifier" ? classified : { ...scoped, question: null },
          },
    );
    await expect(scopeCourse("vaccines", [], { meter: metered })).rejects.toThrow(problem);
  });
});

it("scopes in one go when no person is there to answer", async () => {
  const { metered, asked } = scriptedDeps((request, count) => {
    if (request.label === "classifier") return { record: classified };
    if (request.label === "scoper")
      return { record: { ...scoped, question: count === 1 ? scoped.question : null } };
    return { record: outline };
  });
  const draft = await scopeWithoutPerson("vaccines", { meter: metered });
  expect(asked.map((r) => r.label)).toEqual(["classifier", "scoper", "scoper", "outliner"]);
  expect(draft.status).toBe("complete");
  expect(draft.outline).toHaveLength(1);
});
