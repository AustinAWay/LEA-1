import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, expect, it } from "vitest";
import { loadCourse } from "../../../src/pipeline/course/load-course.ts";
import type { CourseLesson, CourseTopic } from "../../../src/pipeline/course/types.ts";
import { withContentLanguage } from "../../../src/pipeline/language.ts";
import { sha256 } from "../../../src/pipeline/run/inputs-hash.ts";
import { writeJsonAtomic } from "../../../src/pipeline/run/json-file.ts";
import { prepareWriter, writerFor } from "./writer-inputs.ts";

const folders: string[] = [];
const course = loadCourse(join(import.meta.dirname, "../fixtures/rail-course.json"));
const expectedDigests = [
  [
    "1570967b8e2393cd09fc5a6c52c7e60b5f6751902a6a62ab5a50b475f0ab2d5f",
    "0d3f1ab388f8b97aa3bb9b1e13322523457568d9c24e556770fdd2aeda788c66",
  ],
  [
    "e8969d225028de59e5fd42cb9236800780742e2387028981379eab87d5290c85",
    "128011292d736d10c36783378adfc5379dd14494254e50152f48913fdd6190ad",
  ],
  [
    "ecdf03575ce08ac64abb451a4c0cb9062f3f14bab1a2199ad9f6e5a1f5f7e805",
    "4535bb610c4277b054cba0f6c19547c2897f3f7d317d2f901aeb09f072eab356",
  ],
];

function output() {
  const dir = mkdtempSync(join(tmpdir(), "writerProfile-"));
  folders.push(dir);
  return dir;
}
afterEach(() => {
  for (const dir of folders.splice(0)) rmSync(dir, { recursive: true, force: true });
});

it("pins the released writing prompts and their input hashes", () => {
  const dir = output();
  const { manifest } = prepareWriter(course, dir);
  expect(manifest.prompts.map((p) => [p.promptSha256, p.inputsHash])).toEqual(expectedDigests);
  for (const item of manifest.prompts) {
    const file = readFileSync(join(dir, "prompts", item.file), "utf8");
    const [system, user] = file
      .slice("# LEA · Instructions\n\n".length, -1)
      .split("\n\n# LEA · Teaching material\n\n");
    expect(sha256(`${system}\n\0\n${user}`)).toBe(item.promptSha256);
    expect(file).not.toMatch(/LEARNING CHECK|Stay within the supplied facts/);
  }
});

function withFirstTopic(change: (t: CourseTopic, lesson: CourseLesson) => CourseTopic) {
  const source = structuredClone(course.file);
  const first = source.units[0]?.lessons[0];
  const topic = first?.topics[0];
  if (!first || !topic) throw new Error("Missing test topic");
  first.topics[0] = change(topic, first);
  const path = join(output(), "course.json");
  writeJsonAtomic(path, source);
  return loadCourse(path);
}

it("keeps the planned misconception out of the factual list without changing the source course", () => {
  const source = withFirstTopic((topic) => {
    if (topic.closing.mode !== "misrule") throw new Error("Missing test misconception");
    return { ...topic, atoms: [...topic.atoms, topic.closing.mistakenBelief.toUpperCase()] };
  });
  const prepared = prepareWriter(source, output());
  expect(prepared.manifest.prompts[1]?.promptSha256).toEqual(expectedDigests[1]?.[0]);
  expect(prepared.course.file.units[0]?.lessons[0]?.topics[0]?.atoms).toHaveLength(4);
  expect(source.file.units[0]?.lessons[0]?.topics[0]?.atoms).toHaveLength(5);
});

it("rejects a placeholder instead of presenting it as a factual limit", () => {
  const source = withFirstTopic((topic) => ({
    ...topic,
    closing: { mode: "bound", scopeLimit: "Stay within the supplied facts." },
  }));
  expect(() => prepareWriter(source, output())).toThrow(/placeholder/);
});

it("removes an introductory misrule from topic and recap facts across punctuation and spacing", () => {
  const source = withFirstTopic((topic, lesson) => {
    lesson.introMisconception = "Distance can be negative.";
    lesson.atoms.push("DISTANCE can  be negative");
    return { ...topic, atoms: [...topic.atoms, "Distance can be negative!"] };
  });
  const prepared = prepareWriter(source, output());
  const lesson = prepared.course.file.units[0]?.lessons[0];
  expect(lesson?.atoms).toEqual(course.file.units[0]?.lessons[0]?.atoms);
  expect(lesson?.topics[0]?.atoms).toHaveLength(4);
  expect(lesson?.introMisconception).toBe("Distance can be negative.");
});

it("checks the visible Spanish titles before writing while retaining quoted English definitions", () => {
  const source = withFirstTopic((topic) => ({ ...topic, term: "How to read the map" }));
  const unit = source.file.units[0];
  const lesson = unit?.lessons[0];
  const first = lesson?.topics[0];
  if (!unit || !lesson || !first) throw new Error("Missing test topic");
  source.file.courseName = "Mapas";
  unit.title = "Rutas";
  lesson.title = "Cómo leer una ruta";
  withContentLanguage("es", () => {
    expect(() => prepareWriter(source, output())).toThrow(/título en español/);
    const localized = structuredClone(source.file);
    for (const item of localized.units) {
      for (const part of item.lessons) {
        part.topics.forEach((topic, index) => {
          topic.term = `Mapa ${index + 1}`;
        });
      }
    }
    const path = join(output(), "course.json");
    writeJsonAtomic(path, localized);
    const prepared = prepareWriter(loadCourse(path), output());
    expect(prepared.course.topicById.get(first.id)?.definition).toBe(first.definition);
    const dir = output();
    const { manifest } = prepareWriter(loadCourse(path), dir, "focused");
    for (const { file } of manifest.prompts) {
      const preview = readFileSync(join(dir, "prompts", file), "utf8");
      expect(preview.match(/español latinoamericano/g)).toHaveLength(1);
    }
  });
});

it("refuses a supplied course that teaches its own misconception", () => {
  const source = withFirstTopic((topic, lesson) => {
    lesson.introMisconception = topic.definition;
    return topic;
  });
  expect(() => prepareWriter(source, output())).toThrow(/conflicting definition/);
});

it("refuses a lesson whose boundary teaches an introductory misconception", () => {
  const source = withFirstTopic((topic, lesson) => {
    const scopeLimit = "Distance can be negative.";
    lesson.introMisconception = scopeLimit;
    return { ...topic, closing: { mode: "bound", scopeLimit } };
  });
  expect(() => prepareWriter(source, output())).toThrow(/conflicting boundary/);
});

it("routes each prerequisite to the verified topic that teaches it", () => {
  const dir = output();
  const [a, b] = [...course.topicById.keys()];
  if (!a || !b) throw new Error("Expected two topics");
  const write = (file: string, value: unknown) => writeJsonAtomic(join(dir, `${file}.json`), value);
  const goal = "Explain why the return trip matters.";
  const observation = "Trace the entire walk with a finger.";
  const link = "Compare the full path with the two endpoints.";
  write("01-scope", { brief: { goal, evidence: "Predict the result after a return trip." } });
  write("01-prerequisites", {
    format: "prerequisite-plan-v1",
    objectives: [
      { label: "o1", name: "Measure the path" },
      { label: "o2", name: "Compare the endpoints" },
    ],
    roots: [{ objective: "o1", startingPoint: observation }],
    edges: [{ objective: "o2", needs: "o1", reason: link }],
  });
  write("03-prerequisites", {
    status: "ready",
    bindings: [
      { objective: "o2", atom: "y" },
      { objective: "o1", atom: "x" },
    ],
  });
  const first = { id: `${a}#1`, atom: "x" };
  const second = { id: `${b}#1`, atom: "y" };
  write("04-lineage", { format: "course-lineage-v1", bindings: [first, second] });
  const prompt = (mode: "generalized" | "reasoned" | "anchored", id: string) => {
    const folder = join(dir, `writing-${mode}`);
    const { manifest } = prepareWriter(course, folder, mode);
    const file = manifest.prompts.find((p) => p.id === id)?.file;
    if (!file) throw new Error("Missing prompt");
    return readFileSync(join(folder, "prompts", file), "utf8");
  };
  const root = prompt("reasoned", a);
  const next = prompt("reasoned", b);
  const anchored = prompt("anchored", a);
  expect(anchored).toContain(
    "put the term, a plain definition and an everyday observation together in sentence one",
  );
  expect(anchored).not.toContain("Begin with an everyday observation");
  expect(root).toContain("Begin with an everyday observation");
  expect(root).toContain(observation);
  expect(root).not.toContain(link);
  expect(next).toContain(link);
  expect(next).toContain(goal);
  expect(next).not.toContain(observation);
  expect(next.split("# LEA · Teaching material")[0]).not.toContain(link);
  expect(prompt("generalized", b)).not.toContain(link);
  write("04-lineage", { format: "course-lineage-v1", bindings: [first] });
  expect(() => prompt("reasoned", b)).toThrow(/missing from the writing sequence/);
});

it("uses the short spoken budget for worked topics and recaps", () => {
  const dir = output();
  const writer = prepareWriter({ ...course, shortClips: true }, dir);
  expect(writer.course.shortClips).toBe(true);
  for (const item of writer.manifest.prompts) {
    const text = readFileSync(join(dir, "prompts", item.file), "utf8");
    expect(text).toContain("30-second");
    expect(text).toContain("72 words");
    expect(text).not.toContain("80 to 95 words");
    if (item.kind === "topic") expect(item.file).toContain("-w72.md");
  }
});

it("keeps oral retrieval separate from declarative Spanish instruction", () => {
  const source = withFirstTopic((topic) => ({ ...topic, term: "Distancia" }));
  const first = source.order[0];
  if (!first) throw new Error("Missing example");
  const topic = { id: first.conceptId, kind: "topic" } as const;
  withContentLanguage("es", () => {
    const legacy = writerFor(false)(source, topic);
    expect(legacy.user).toContain("pregunta");
    expect(legacy.system).toContain("single practice cue");
    expect(legacy.system).not.toContain("Reserve all questions");
    for (const mode of [true, "planned"] as const) {
      const prompt = writerFor(mode)(source, topic);
      expect(prompt.system).toContain("es-419");
      expect(prompt.system).toContain("Reserve all questions");
      expect(prompt.system).not.toContain("single practice cue");
      expect(prompt.user).not.toMatch(/pregunta|Usa ¿/);
      expect(prompt.directInstruction).toBe(true);
    }
  });
});
