import { z } from "zod";

export const designModes = [
  "grounded",
  "worked",
  "sequenced",
  "focused",
  "declarative",
  "generalized",
  "reasoned",
  "anchored",
  "paired",
] as const;
export type DesignMode = (typeof designModes)[number];

export function anchored(mode: unknown) {
  return mode === "anchored" || mode === "paired";
}

export function focused(mode: DesignMode) {
  return (
    mode === "focused" ||
    mode === "declarative" ||
    mode === "generalized" ||
    mode === "reasoned" ||
    anchored(mode)
  );
}

const note = z.string().trim().min(1).max(600);
const refs = z.array(note);
const verdict = z.strictObject({ pass: z.boolean(), reason: note });
export const exampleReview = z.strictObject({
  support: verdict,
  reasoning: verdict,
  clarity: verdict,
  distinction: verdict,
  decision: verdict.optional(),
  nonExample: verdict.optional(),
});
export const exampleProposal = z.strictObject({
  kind: z.enum(["assigned", "illustration", "application"]),
  sourceIds: refs.min(1),
  label: note,
  setup: note,
  task: note,
  action: note,
  result: note,
  why: note,
  distinction: note,
  nonExample: z.strictObject({ change: note, result: note, why: note }).optional(),
});
const workedExample = exampleProposal.extend({ review: exampleReview });
export type WorkedExample = z.infer<typeof workedExample>;

const choice = z.strictObject({
  primary: note,
  support: refs,
  example: note.nullable(),
  objective: note,
  rule: note.optional(),
  meaning: note,
  rationale: note,
});
const sequence = z
  .array(
    z.strictObject({
      paragraph: z.int().positive(),
      purpose: note,
      explain: note,
      sourceIds: refs.min(1),
    }),
  )
  .min(1);
export const designSchema = z.strictObject({
  learnerCan: z.string().nullable(),
  bigIdea: z.string().nullable(),
  selection: choice,
  demonstration: workedExample.nullable().optional(),
  steps: sequence,
});
export type ScriptDesign = z.infer<typeof designSchema>;

export function designMode(design: ScriptDesign): DesignMode {
  if (design.selection.rule) return "paired";
  return design.demonstration === undefined ? "grounded" : "worked";
}

export function selectedIds(c: ScriptDesign["selection"]) {
  return [c.primary, ...c.support, ...(c.example && c.example !== c.primary ? [c.example] : [])];
}
