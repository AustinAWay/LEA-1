import { inSpanish } from "../language.ts";
import { gateResult } from "./gate-result.ts";
import { paragraphsOf } from "./text.ts";

const audienceCue =
  /[?？¿]|(?:^|[.!]\s+|\n)\s*(?:your turn|now you try|try it|pause (?:here|the video)|take a (?:guess|moment)|can you|what (?:is|are|do|does|would|if)|which (?:one|of)|tell me|repeat after me|say it (?:back|aloud)|think about|guess|count the|answer the question)\b/iu;

const spanishCue =
  /(?:^|[.!]\s+|\n)\s*¡?(?:ahora,?\s+)?(?:te toca|es tu turno|tu turno|inténtalo|prueba tú|haz una pausa|pausa el (?:video|vídeo)|adivina|dime|repite (?:conmigo|después de mí)|di(?:lo)? en voz alta|cuenta (?:los|las)|responde (?:a )?la pregunta)(?!\p{L})/iu;
const spanishSetup =
  /^(?:por ejemplo,?\s+)?(?:supón|supongamos|imagina|imagínate|imaginemos|piensa en|digamos que)(?!\p{L})/iu;

const directedSetup =
  /^(?:for example,?\s+)?(?:suppose|imagine|picture (?:this|a|an|the)|think of|let['’]s (?:say|imagine))\b/iu;
export const directSetupFeedback =
  "Start paragraph 2 with the event or given directly. Keep the case and reasoning. Remove the direction to the listener.";

export function directInstructionGate(script: string, modeling?: "declarative") {
  if (modeling === "declarative") {
    const example = paragraphsOf(script)[1];
    if (example && (directedSetup.test(example) || (inSpanish() && spanishSetup.test(example))))
      return gateResult("directInstruction", false, directSetupFeedback, [example]);
  }
  const cue = audienceCue.exec(script) ?? (inSpanish() ? spanishCue.exec(script) : null);
  return gateResult(
    "directInstruction",
    !cue,
    cue ? "The narration asks the learner for a response" : "Declarative explanation",
    cue ? [cue[0].trim()] : [],
  );
}
