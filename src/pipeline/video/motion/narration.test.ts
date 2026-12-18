import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { parseCourse } from "../../course/load-course.ts";
import { withContentLanguage } from "../../language.ts";
import { sha256 } from "../../run/inputs-hash.ts";
import type { ScriptCell } from "../../run/scripts/script-cell.ts";
import { checkCell, loadNarrations, matchesTake } from "./narration.ts";
import { simpleStoryboard } from "./simple.ts";

const folders: string[] = [];
afterEach(() => {
  for (const dir of folders.splice(0)) rmSync(dir, { recursive: true, force: true });
});
const cell: ScriptCell = {
  n: 1,
  id: "A-1::recall",
  unit: 1,
  unitTitle: "Counting",
  kind: "topic",
  stem: "001-recall",
  term: "Recall",
  lesson: "A-1",
  lessonTitle: "Finding recall",
  lessonStatement: "Use all the positives.",
  words: 2,
  converged: true,
  rounds: 1,
  checkedBy: "stand-in",
  madeBy: "anthropic",
  gates: 3,
  judges: 2,
  definition: null,
  failed: [],
  escalation: null,
};
const course = parseCourse(
  {
    courseName: "Metrics",
    courseCode: "A",
    units: [
      {
        unit: 1,
        title: "Counting",
        lessons: [
          {
            id: "A-1",
            title: "Finding recall",
            statement: "Use all the positives.",
            introMisconception: null,
            atoms: ["First find the actual positives."],
            topics: [
              {
                id: cell.id,
                term: cell.term,
                grain: "standalone",
                parentId: null,
                definition: "Recall counts relevant items found.",
                atoms: ["Recall measures the fraction of positives found."],
                example: null,
                closing: { mode: "bound", scopeLimit: "Only positives count." },
              },
            ],
          },
        ],
      },
    ],
  },
  "motion",
);
function read(
  script: string,
  tokens: string[],
  c: ScriptCell = cell,
  target = course,
  language?: string,
) {
  const dir = mkdtempSync(join(tmpdir(), "motion-"));
  folders.push(dir);
  writeFileSync(join(dir, "001-recall.txt"), script);
  writeFileSync(
    join(dir, "001-recall.words.json"),
    JSON.stringify({
      id: cell.stem,
      language,
      words: tokens.map((w, i) => ({ w, s: i * 0.4, e: i * 0.4 + 0.34 })),
      duration: tokens.length * 0.4,
    }),
  );
  return loadNarrations({ course: target, cells: [c], scriptsDir: dir, audioDir: dir });
}
describe("binding a voice take to checked course facts", () => {
  it("uses the same one-based atom IDs as the output screen", () => {
    const [n] = read("Find positives.", ["Find", "positives."]);
    expect(n?.facts).toEqual([
      { id: "A-1::recall#1", statement: "Recall measures the fraction of positives found." },
    ]);
  });
  it("carries recap facts and member facts together", () => {
    const [n] = read("Find positives.", ["Find", "positives."], {
      ...cell,
      id: "A-1",
      kind: "recap",
    });
    expect(n?.facts.map((f) => f.id)).toEqual(["A-1#1", "A-1::recall#1"]);
  });
  it("keeps original fact IDs when the recap repeats claims from its topics", () => {
    const file = structuredClone(course.file);
    const lesson = file.units[0]?.lessons[0];
    if (!lesson) throw new Error("Missing lesson");
    const target = parseCourse(
      {
        ...file,
        units: file.units.map((unit) => ({
          ...unit,
          lessons: [
            {
              ...lesson,
              atoms: ["Recall measures the fraction of positives found.", ...lesson.atoms],
            },
          ],
        })),
      },
      course.path,
    );
    const [n] = read(
      "Find positives.",
      ["Find", "positives."],
      {
        ...cell,
        id: "A-1",
        kind: "recap",
      },
      target,
    );
    expect(n?.facts).toEqual([
      { id: "A-1#2", statement: "First find the actual positives." },
      { id: "A-1::recall#1", statement: "Recall measures the fraction of positives found." },
    ]);
  });
  it("allows a spoken form while rejecting a changed number", () => {
    expect(matchesTake("Count 10 emails.", ["Count", "ten", "emails."], [])).toBe(true);
    expect(matchesTake("Count 11 emails.", ["Count", "ten", "emails."], [])).toBe(false);
  });
  it("accepts equivalent Spanish accents but rejects altered meanings and wrong-language takes", () => {
    const tokens = ["¿Cua\u0301ntos", "años?", "tres."];
    withContentLanguage("es", () => {
      expect(matchesTake("¿Cuántos años? 3.", tokens, [])).toBe(true);
      expect(matchesTake("¿Cuántos años? 4.", tokens, [])).toBe(false);
      expect(matchesTake("Sí.", ["Si."], [])).toBe(false);
      expect(() => read("Hola.", ["Hola."], cell, course, "en")).toThrow(/language/);
      expect(read("Hola.", ["Hola."], cell, course, "es-MX")).toHaveLength(1);
      expect(read("Hola.", ["Hola."])).toHaveLength(1);
    });
    expect(() => read("Hola.", ["Hola."], cell, course, "es")).toThrow(/language/);
  });
  it("keeps paragraph citations aligned when the Spanish take expands a percentage", () => {
    withContentLanguage("es", () => {
      const script =
        "¿Qué pasa si solo recuperas el 50 % de los artículos?\n\nEso equivale a la mitad del grupo.";
      const spoken =
        "¿Qué pasa si solo recuperas el cincuenta por ciento de los artículos? Eso equivale a la mitad del grupo.";
      const [n] = read(script, spoken.split(" "));
      const fact = n?.facts[0];
      if (!n || !fact) throw new Error("Missing narration");
      const plans = new Map([
        [
          cell.id,
          {
            cell: { kind: "topic" as const, id: cell.id },
            steps: [
              { paragraph: 1, move: "retrieve" as const, sources: [] },
              {
                paragraph: 2,
                move: "reconstruct" as const,
                sources: [{ ...fact, role: "definition" as const }],
              },
            ],
            checks: [
              {
                kind: "compare",
                cue: { paragraph: 1, position: "last" },
                answer: { paragraph: 2, sourceIds: [fact.id] },
                feedback: { paragraph: 3, sourceIds: [fact.id] },
              },
            ] as const,
          },
        ],
      ]);
      expect(n.script).toBe(script);
      expect(simpleStoryboard([n], new Map(), plans).parts[0]?.shots).toMatchObject([
        { word: 1, atoms: [] },
        { word: 13, atoms: [1], scene: { text: "Eso equivale a la mitad del grupo." } },
      ]);
    });
  });
  it("rejects a different recorded script or stale output screen", () => {
    expect(() => read("Find positives.", ["Find", "negatives."])).toThrow(/mismatched narration/);
    expect(() =>
      read("Find positives.", ["Find", "positives."], {
        ...cell,
        screenedScriptSha256: sha256("Find negatives."),
      }),
    ).toThrow(/after screening/);
    expect(() =>
      read("Find positives.", ["Find", "positives."], { ...cell, lesson: "wrong" }),
    ).toThrow(/unknown topic/);
  });
  it.each(["../outside", "/tmp/file", "C:\\outside", "bad/child", "file\u0000name", "..", ""])(
    "rejects unsafe stems %s",
    (stem) => {
      expect(() => checkCell({ ...cell, stem })).toThrow(/stem/);
    },
  );
});
