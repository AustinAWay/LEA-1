import { gateResult } from "../gates/gate-result.ts";
import type { GateContext } from "../gates/types.ts";
import { teachingExchangeFor, teachingPlanFor } from "../prompts/assessment/teaching-plan.ts";
import { readingProfile } from "../reading/profile.ts";
import { spanishProse, spanishReadability } from "../reading/spanish.ts";

export function spanishChecks({ course, cell, draft }: GateContext, directInstruction = false) {
  const { script } = draft;
  const issue = spanishProse(script);
  const grade = readingProfile(course.file.audience).topicFkMax;
  const minimum = grade <= 5 ? 75 : grade <= 9 ? 65 : 55;
  const { score } = spanishReadability(script);
  const results = [
    gateResult("spanishLanguage", !issue, issue ?? "Español con puntuación completa"),
    gateResult(
      "spanishReadability",
      score >= minimum,
      "Índice de Szigriszt-Pazos estimado " +
        score +
        " (mínimo " +
        minimum +
        "). Usa palabras comunes y frases breves.",
    ),
  ];
  if (cell.kind === "topic" && !directInstruction) {
    const plan = teachingPlanFor(course, cell);
    const exchange = teachingExchangeFor(plan, script);
    const position = plan.checks[0].cue.position === "last" ? "última" : "penúltima";
    results.push(
      gateResult(
        "spanishRetrieval",
        !!exchange?.cue.includes("¿"),
        "Formula una pregunta en la " +
          position +
          " oración del segundo párrafo. Da la respuesta justo después.",
      ),
    );
  }
  return results;
}
