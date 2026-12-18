import { expect, it } from "vitest";
import { z } from "zod";
import { withContentLanguage } from "../../language.ts";
import { academicScene, diagramScene, sceneSchema } from "./scene-schema.ts";

const subject = { label: "Input", icon: "array" };

it("checks Spanish scene copy without translating mathematical expressions", () => {
  const foreign = {
    kind: "retrieval",
    question: "¿Qué dato falta?",
    answer: "The total is missing.",
  };
  expect(sceneSchema.safeParse(foreign).success).toBe(true);
  withContentLanguage("es", () => {
    expect(sceneSchema.safeParse(foreign).success).toBe(false);
    expect(sceneSchema.safeParse({ ...foreign, answer: "El total." }).success).toBe(true);
    expect(
      sceneSchema.safeParse({ ...foreign, question: "Qué dato falta?", answer: "El total." })
        .success,
    ).toBe(false);
    const steps = [
      { expression: "? + 1 = 4", reason: "Falta el valor inicial." },
      { expression: "4 − 1 = 3", reason: "Resta un punto." },
    ];
    expect(
      sceneSchema.safeParse({ kind: "worked", title: "El valor inicial", steps }).success,
    ).toBe(true);
  });
});

it("rejects duplicate group labels written with different encodings of a Spanish accent", () => {
  const group = {
    kind: "overlap",
    title: "Instrumentos",
    left: { label: "Percusión", total: 10 },
    right: { label: "PERCUSIO\u0301N", total: 8 },
    shared: 2,
    sharedLabel: "Ambos",
  };
  expect(sceneSchema.safeParse(group).success).toBe(false);
  expect(sceneSchema.safeParse({ ...group, right: { label: "Viento", total: 8 } }).success).toBe(
    true,
  );
});

it("provides a closed diagram vocabulary to the storyteller", () => {
  const schema = z.toJSONSchema(sceneSchema, { target: "draft-7" });
  expect(schema.oneOf).toHaveLength(11);
  expect(sceneSchema.parse({ kind: "concept", subject, detail: "  Start here. " })).toEqual({
    kind: "concept",
    subject,
    detail: "Start here.",
  });
});

it.each([
  { kind: "svg", path: "M0 0" },
  { kind: "concept", subject, detail: "Input", style: "fill:red" },
  { kind: "concept", subject: { ...subject, src: "file:///image" }, detail: "Input" },
  { kind: "concept", subject: { ...subject, icon: "toString" }, detail: "Input" },
  { kind: "flow", title: "Trace", steps: [subject] },
  { kind: "flow", title: "Trace", steps: Array(5).fill(subject) },
  { kind: "cycle", title: "Trace", steps: [subject, subject] },
  { kind: "retrieval", question: "Why?", answer: " ".repeat(25) },
  { kind: "retrieval", question: "Why?", answer: "\u200B\u200C" },
  { kind: "retrieval", question: "Why?", answer: "y".repeat(97) },
  { kind: "retrieval", question: "Why?", answer: "x\u0000" },
  { kind: "retrieval", question: "Why?", answer: "x\ud800" },
  { kind: "retrieval", question: "Why?", answer: "x\u202e" },
])("rejects unsafe or unbounded scene %#", (draft) => {
  expect(sceneSchema.safeParse(draft).success).toBe(false);
});

it.each([-1, 1e10, Infinity, NaN, "1"])("rejects invalid quantity %s", (value) => {
  const items = [
    { label: "A", value },
    { label: "B", value: 1 },
  ];
  expect(
    sceneSchema.safeParse({ kind: "quantities", title: "Areas", unit: "m²", items }).success,
  ).toBe(false);
});

it("permits math placeholders in Spanish examples while validating visible prose", () => {
  withContentLanguage("es", () => {
    const panel = { image: "suma.png", heading: "¿Cuánto suman?" };
    const illustration = (item: string) =>
      academicScene.safeParse({
        kind: "academic",
        board: [{ ...panel, example: { shape: "plain", items: ["2", "3", item] } }],
      }).success;
    const diagram = (term: string) =>
      diagramScene.safeParse({
        kind: "diagram",
        board: { title: "La suma", left: { label: "Operación", terms: [term] } },
      }).success;
    expect(illustration("?")).toBe(true);
    expect(diagram("2 + 3 = ?")).toBe(true);
    for (const value of ["Cuánto suman?", "The total is five.", "2 + 3 = ??"]) {
      expect(illustration(value)).toBe(false);
      expect(diagram(value)).toBe(false);
    }
  });
});
