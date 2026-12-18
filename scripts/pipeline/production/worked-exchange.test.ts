import { dirname, join } from "node:path";
import { expect, it } from "vitest";
import { z } from "zod";
import { loadCourse } from "../../../src/pipeline/course/load-course.ts";
import { slugOf } from "../../../src/pipeline/course/topic-id.ts";
import { readJsonFile, writeJsonAtomic } from "../../../src/pipeline/run/json-file.ts";
import { answer, course, flags, simulate, workspace } from "./exchange.test-support.ts";
import { runProduction } from "./produce.ts";

const fileSchema = z.looseObject({
  result: z.record(z.string(), z.unknown()),
});
const exercise = "A single application";

it("reserves earlier screened examples in the next selection, writer and review without turning them into facts", async () => {
  const input = loadCourse(course).file;
  const earlier = input.units[0]?.lessons[0]?.topics[0];
  const later = input.units[0]?.lessons[0]?.topics[1];
  if (!earlier || !later) throw new Error("This check requires two topics");
  earlier.example = null;
  const path = join(workspace(), "two.json");
  writeJsonAtomic(path, input);
  const { requests } = await simulate(false, path);
  const second = (label: string) => requests.filter((q) => q.label === label).at(-1)?.user;
  const selection = second("choose worked example");
  expect(selection).toContain('"excluded":["A single application"]');
  const writer = requests.find((q) => q.label === `${later.id} generate`);
  const mapEntry = `"key":"${slugOf(earlier.id)}","positive":{"label":"${exercise}"`;
  expect(writer?.user).toContain(mapEntry);
  expect(second("check teaching moves (topic)")).toContain(mapEntry);
  expect(second("verify narrated claims")).not.toContain(exercise);
  const reviews = requests.filter((q) => q.label === "weigh interacting ideas");
  const taught = reviews.map(
    (q) => q.user.split("## Previously learned")[1]?.split("## Target and allowances")[0],
  );
  expect(taught).toHaveLength(3);
  expect(taught[0]).not.toContain("Distance");
  expect(taught[1]).not.toContain("Displacement");
  expect(taught[2]).toContain('["Distance"]');
  expect(taught[2]).not.toContain("Displacement");
  expect(taught[2]).not.toContain(exercise);
  expect(
    requests
      .filter((q) => q.label === "select teaching facts")
      .map((q) => q.user.match(/"prior":\[.*?\]/u)?.[0]),
  ).toEqual(['"prior":[]', '"prior":[]', '"prior":["Distance"]']);
  expect(second(`output-screen ${later.id}`)).not.toContain(exercise);
});

async function run(fault: string) {
  const root = workspace();
  const input = loadCourse(course).file;
  const topic = input.units[0]?.lessons[0]?.topics[0];
  if (!topic) throw new Error("Expected a topic");
  topic.example = null;
  topic.closing = { mode: "bound", scopeLimit: topic.definition };
  const path = join(root, "input.json");
  writeJsonAtomic(path, input);
  const log: string[] = [];
  const requests: ReturnType<typeof answer>[] = [];
  let applied = false;
  const code = await runProduction(
    flags.map((arg) => (arg === course ? path : arg)),
    root,
    (line) => {
      log.push(line);
      if (!line.startsWith("session: ")) return;
      const file = line.slice("session: ".length);
      const req = answer(file, false);
      requests.push(req);
      if (applied || req.label !== fault || !req.user.includes("A model train rolls")) return;
      const output = join(dirname(file), req.responseFile);
      const reply = fileSchema.parse(readJsonFile(output));
      const key = fault.startsWith("check teaching moves") ? "caseExplained" : "demonstration";
      reply.result[key] = {
        pass: false,
        reason: "State why the second leg counts.",
        ...(key === "demonstration" && { evidence: null }),
      };
      writeJsonAtomic(output, reply);
      applied = true;
    },
  );
  expect(code, log.join("\n")).toBe(0);
  expect(applied).toBe(true);
  return { requests, topic };
}

it.each(["check teaching moves (topic)", "instruction review (instruction)"])(
  "keeps the chosen example through %s, edit and review from the top",
  async (fault) => {
    const { requests, topic } = await run(fault);
    const draft = requests.findIndex((r) => r.label === `${topic.id} generate`);
    const edit = requests.findIndex((r) => r.label === "surgical edit");
    expect(edit).toBeGreaterThan(draft);
    expect(requests[edit - 1]?.label).toBe(fault);
    expect(requests.slice(edit + 1, edit + 3).map((r) => r.label)).toEqual([
      "instruction review (coverage)",
      "verify narrated claims",
    ]);
    const elements = requests.filter(
      (r) => r.label === "check teaching moves (topic)" && r.user.includes("A model train rolls"),
    );
    expect(elements).toHaveLength(2);
    for (const req of [requests[draft], ...elements, requests[edit]]) {
      expect(req?.user).toContain(exercise);
      expect(req?.user).not.toContain(`${slugOf(topic.id)}: none`);
      expect(req?.user).not.toContain("Limit to demonstrate:");
      expect(req?.user).not.toContain("The result follows from the givens.");
    }
    expect(requests[edit]?.user).toContain("State why the second leg counts.");
    expect(requests[edit]?.user).toContain('"nonExample"');
    expect(requests.filter((r) => r.label === `output-screen ${topic.id}`)).toHaveLength(1);
  },
);
