import { existsSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { expect, it } from "vitest";
import { z } from "zod";
import { meter } from "../../../src/pipeline/atoms/deps.ts";
import { loadCourse } from "../../../src/pipeline/course/load-course.ts";
import { promptSha256 as hashPrompt } from "../../../src/pipeline/run/inputs-hash.ts";
import {
  readJsonFile,
  writeFileAtomic,
  writeJsonAtomic,
} from "../../../src/pipeline/run/json-file.ts";
import { productionArgs } from "./args.ts";
import { course, flags, request, scripts, simulate, workspace } from "./exchange.test-support.ts";
import { inspectProduction, locateProduction } from "./inspect.ts";
import { runProduction } from "./produce.ts";
import { productionSession } from "./session.ts";
import { runInWorkspace } from "./workspace.ts";

it("selects facts, plans each script, then sends the exact saved prompts through all nine reviews and screening", async () => {
  const { root, dir, requests, log } = await simulate();
  expect(log).toContain("script runner: SESSION");
  expect(log).not.toContain("script runner: LIVE");
  expect(requests).toHaveLength(43);
  const writers = requests.filter((r) => r.label.endsWith(" generate"));
  expect(writers).toHaveLength(3);
  for (const writer of writers) {
    const index = requests.indexOf(writer);
    const topic = writer.label.includes("::");
    expect(requests.slice(index - (topic ? 4 : 2), index).map((r) => r.label)).toEqual([
      "select teaching facts",
      ...(topic ? ["choose worked example", "review worked example"] : []),
      "plan teaching moves",
    ]);
    expect(writer.user).toContain("TEACHING PLAN");
    if (topic) {
      expect(writer.user).toContain("stand-alone 30-second video");
      expect(writer.user).toContain("72 words");
      expect(writer.system).not.toContain("45 to 65");
      expect(writer.user).not.toContain("The result follows from the givens.");
    }
  }
  expect(writers[0]?.user).not.toContain("EARLIER SCREENED SCRIPTS");
  expect(writers[1]?.user).toContain("You can travel a long way");
  expect(writers[1]?.user).not.toContain("A track inspector walks");
  expect(writers[2]?.user).toContain("A model train rolls");
  const prompts = z
    .object({ prompts: z.array(z.object({ id: z.string(), promptSha256: z.string() })) })
    .parse(readJsonFile(join(dir, "writing/inputs.json"))).prompts;
  for (const { id, promptSha256 } of prompts) {
    const sent = requests.find((item) => item.label === `${id} generate`);
    if (!sent) throw new Error("Writer request missing");
    expect(hashPrompt(sent)).toBe(promptSha256);
  }
  const cells = z
    .array(
      z.object({ stem: z.string(), kind: z.string(), judges: z.literal(4), checkedBy: z.null() }),
    )
    .parse(readJsonFile(join(dir, "cells.json")));
  expect(cells.map((cell) => cell.kind)).toEqual(["topic", "topic", "recap"]);
  expect(
    cells.map((cell) => readFileSync(join(dir, "scripts", `${cell.stem}.txt`), "utf8").trim()),
  ).toEqual(scripts);
  expect(readJsonFile(join(dir, "06-exchanges.json"))).toMatchObject(
    Array.from({ length: 3 }, () => ({ exchange: null })),
  );
  expect(await inspectProduction(["--inspect", "out", "--verify"], root)).toMatchObject({
    stage: "scripts",
    mode: "session",
    accounting: { calls: 43, unpriced: 43 },
  });
});

it("ties each unpriced writing call to its session receipt without claiming a model answered", async () => {
  const { dir, requests } = await simulate();
  const costs = readJsonFile(join(dir, "writing/cost-events.json"));
  expect(costs).toHaveLength(requests.length);
  for (const request of requests) {
    const receipt = readJsonFile(join(dir, "exchange", `${request.id}.receipt.json`));
    expect(receipt).toMatchObject({ requestId: request.requestId });
    expect(costs).toContainEqual(
      expect.objectContaining({
        requestId: request.requestId,
        agent: request.agent,
        model: `session/${request.agent}`,
        vendor: null,
        answeredModel: null,
        priced: false,
        usd: null,
      }),
    );
  }
  const totals = { unpricedCalls: requests.length };
  expect(readJsonFile(join(dir, "writing/run-meta.json"))).toMatchObject(totals);
  expect(readJsonFile(join(dir, "writing/finals.json"))).toMatchObject({ totals });
});

it("keeps the session attribution in both the replayed cells and the ledger", async () => {
  const { root, dir, requests } = await simulate();
  const flags = ["--produce", "--replay", dir, "--out", "copy"];
  expect(await runProduction(flags, root, () => undefined)).toBe(0);
  const copy = locateProduction(join(root, "copy"));
  expect(copy.state.mode).toBe("replay");
  expect(readJsonFile(join(copy.dir, "cells.json"))).toEqual(readJsonFile(join(dir, "cells.json")));
  const costs = z
    .array(
      z.object({
        model: z.string().startsWith("session/"),
        vendor: z.null(),
        answeredModel: z.null(),
        priced: z.literal(false),
        usd: z.null(),
      }),
    )
    .parse(readJsonFile(join(copy.dir, "writing/cost-events.json")));
  expect(costs).toHaveLength(requests.length);
});

it("rechecks a repaired draft before publishing its final wording", async () => {
  const { requests, dir } = await simulate(true);
  const edit = requests.findIndex((item) => item.label === "surgical edit");
  expect(edit).toBeGreaterThan(0);
  expect(requests.slice(edit + 1).some((item) => item.label === "verify narrated claims")).toBe(
    true,
  );
  expect(readFileSync(join(dir, "scripts/001-t-4ea3addf0438dedf9d511cec.txt"), "utf8").trim()).toBe(
    scripts[0],
  );
});

it("rejects answers bound to another request and cancels pending exchanges", async () => {
  const root = workspace();
  const args = productionArgs(flags, root);
  let exchange = "";
  const log = (line: string) => {
    if (!line.startsWith("session: ")) return;
    const path = line.slice("session: ".length);
    exchange = dirname(path);
    if (!path.endsWith("002.request.json")) return;
    const original = request.parse(readJsonFile(join(exchange, "001.request.json")));
    writeJsonAtomic(join(exchange, "002.response.json"), {
      requestSha256: original.requestSha256,
      author: "editor",
      result: "an old response",
    });
  };
  await runInWorkspace(args, log, async (run) => {
    const session = meter(productionSession(args, run).deps);
    const call = (agent: "scriptWriter" | "scriptAccuracyJudge") =>
      session.llm({
        agent,
        model: session.modelFor(agent),
        label: "generate",
        system: "write",
        user: "lesson",
        maxTokens: 100,
      });
    const results = await Promise.allSettled([call("scriptWriter"), call("scriptAccuracyJudge")]);
    expect(results).toMatchObject([{ status: "rejected" }, { status: "rejected" }]);
    expect(String(results[1]?.status === "rejected" && results[1].reason)).toMatch(
      /does not match/,
    );
    expect(existsSync(join(exchange, "002.receipt.json"))).toBe(false);
    expect(session.costs).toHaveLength(2);
    for (const id of ["001", "002"]) {
      const item = request.parse(readJsonFile(join(exchange, `${id}.request.json`)));
      expect(session.costs).toContainEqual(
        expect.objectContaining({ requestId: item.requestId, priced: false, usd: null }),
      );
    }
    return { status: "blocked", stage: "scripts" };
  });
});

function voice(dir: string, root: string) {
  const cells = z
    .array(z.object({ stem: z.string() }))
    .parse(readJsonFile(join(dir, "cells.json")));
  for (const [i, { stem }] of cells.entries()) {
    const tokens = scripts[i]?.split(/\s+/u) ?? [];
    const audio = join(root, "audio", stem);
    writeJsonAtomic(`${audio}.words.json`, {
      id: stem,
      duration: tokens.length * 0.4,
      words: tokens.map((w, j) => ({ w, s: j * 0.4, e: j * 0.4 + 0.35 })),
    });
    writeFileAtomic(`${audio}.mp3`, "test audio");
  }
}

const from = ["--produce", "--from", "out", "--session", "--takes", "audio", "--out", "movie"];

it("resumes approved scripts without repeating generation or forcing quizzes", async () => {
  const { root, dir } = await simulate();
  voice(dir, root);
  const calls: string[] = [];
  const code = await runProduction([...from, "--stop-after", "storyboard"], root, (line) => {
    if (!line.startsWith("session: ")) return;
    const path = line.slice("session: ".length);
    const item = request.parse(readJsonFile(path));
    calls.push(item.label);
    const result =
      item.label === "direct motion"
        ? {
            shots: [
              {
                word: 1,
                atoms: [1],
                scene: {
                  kind: "diagram",
                  board: {
                    title: "A path",
                    left: { label: "Start", symbol: "list", terms: ["Finish"] },
                  },
                  change: { kind: "underline", side: "left", item: 1, word: 4 },
                },
              },
            ],
          }
        : { reviews: [{ shot: 1, result: "approve", note: "A path." }] };
    writeJsonAtomic(join(dirname(path), item.responseFile), {
      author: item.agent,
      requestSha256: item.requestSha256,
      result,
    });
  });
  expect(code).toBe(0);
  expect(calls.sort()).toEqual([
    ...Array(3).fill("check motion"),
    ...Array(3).fill("direct motion"),
  ]);
  expect(await inspectProduction(["--inspect", "movie", "--verify", "--quiz"], root)).toMatchObject(
    {
      stage: "storyboard",
      mode: "session",
      questions: [],
    },
  );
  const resumed = locateProduction(join(root, "movie"));
  expect(readJsonFile(join(resumed.dir, "writing/cost-events.json"))).toEqual(
    readJsonFile(join(dir, "writing/cost-events.json")),
  );
  expect(readJsonFile(join(resumed.dir, "cells.json"))).toEqual(
    readJsonFile(join(dir, "cells.json")),
  );
  expect(readJsonFile(join(resumed.dir, "source-run.json"))).toMatchObject({ mode: "session" });
});

it("rejects modified script files before it requests any storyboard", async () => {
  const { root, dir } = await simulate();
  writeFileAtomic(join(dir, "scripts/001-t-4ea3addf0438dedf9d511cec.txt"), "New text.");
  const log: string[] = [];
  await expect(runProduction(from, root, (line) => log.push(line))).rejects.toThrow(
    /integrity:.*001-t/,
  );
  expect(log.some((s) => s.startsWith("session: "))).toBe(false);
});

it("keeps both verified attempts when resuming into the same workspace", async () => {
  const { root, dir } = await simulate();
  voice(dir, root);
  const flags = [...from.slice(0, -1), "out", "--stop-after", "voice"];
  expect(await runProduction(flags, root, () => undefined)).toBe(0);
  expect(await inspectProduction(["--inspect", dir, "--verify"], root)).toMatchObject({
    stage: "scripts",
  });
  expect(await inspectProduction(["--inspect", "out", "--verify"], root)).toMatchObject({
    stage: "voice",
    accounting: { calls: 0 },
  });
});

it("keeps a supplied misconception out of the output screen and the resumed motion brief", async () => {
  const input = loadCourse(course).file;
  const topic = input.units[0]?.lessons[0]?.topics[0];
  if (topic?.closing.mode !== "misrule") throw new Error("Missing test misconception");
  const trap = topic.closing.mistakenBelief;
  topic.atoms.push(trap);
  const path = join(workspace(), "supplied.json");
  writeJsonAtomic(path, input);
  const { root, dir, requests } = await simulate(false, path);
  const screens = requests.filter((item) => item.label.startsWith("output-screen "));
  expect(screens).toHaveLength(3);
  for (const screen of screens) expect(screen.user).not.toContain(trap);
  expect(readJsonFile(join(dir, "course.json"))).toEqual(input);
  voice(dir, root);
  expect(await runProduction([...from, "--stop-after", "voice"], root, () => undefined)).toBe(0);
  const resumed = locateProduction(join(root, "movie"));
  expect(readFileSync(join(resumed.dir, "08-brief.json"), "utf8")).not.toContain(trap);
});
