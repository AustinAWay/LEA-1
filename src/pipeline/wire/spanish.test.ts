import { expect, it } from "vitest";
import { miniCourse } from "../course/fixtures/mini-course.ts";
import type { Cell } from "../course/types.ts";
import { isSuggestion, parseDraft } from "../gates/index.ts";
import { withContentLanguage } from "../language.ts";
import { spanishChecks } from "./spanish.ts";

const compass: Cell = { kind: "topic", id: "MINI-silence::rest-symbol" };
const delayed: Cell = { kind: "topic", id: "MINI-rhythm::beat-counter" };
const lesson: Cell = { kind: "lesson", id: "MINI-rhythm" };

function failures(cell: Cell, practice: string) {
  const script = ["Mira el mapa.", practice, "La marca te da una pista."].join("\n\n");
  const draft = parseDraft(script);
  const checks = withContentLanguage("es", () =>
    spanishChecks({ course: miniCourse(), cell, draft }),
  );
  return checks
    .filter(({ gate, pass }) => !pass && !isSuggestion(gate, cell.kind))
    .map(({ gate }) => gate);
}

it("requires a spoken prompt at the planned retrieval position for each topic", () => {
  const early = "¿Qué ves al sur? Un río.";
  const late = "Mira al sur. ¿Qué ves?";
  expect(failures(compass, early)).toEqual([]);
  expect(failures(compass, late)).toEqual(["spanishRetrieval"]);
  expect(failures(delayed, early)).toEqual(["spanishRetrieval"]);
  expect(failures(delayed, late)).toEqual([]);
  expect(failures(lesson, "Hay un río al sur.")).toEqual([]);
});

it("blocks untranslated narration, broken punctuation and dense wording even on recaps", () => {
  expect(failures(lesson, "This is the only clue you have.")).toContain("spanishLanguage");
  expect(failures(compass, "Qué ves al sur? Un río.")).toContain("spanishLanguage");
  expect(
    failures(
      lesson,
      "La descontextualización dificulta considerablemente la inteligibilidad de generalizaciones metodológicas.",
    ),
  ).toContain("spanishReadability");
});
