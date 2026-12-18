import type { ScriptFormat } from "../config.ts";
import type { Cell, Course } from "../course/types.ts";
import { inSpanish } from "../language.ts";
import { teachingPlanFor } from "./assessment/teaching-plan.ts";
import { instructionSystem } from "./instruction-language.ts";
import { buildLessonPrompt, lessonSystemPrompt } from "./lesson-prompt.ts";
import { buildTopicPrompt, topicSystemPrompt } from "./topic-prompt.ts";

export interface WriterPrompt {
  system: string;
  user: string;
}

export function writerPromptFor(
  course: Course,
  cell: Cell,
  format: ScriptFormat = "course",
  practice: "separate" | "spoken" = inSpanish() ? "spoken" : "separate",
): WriterPrompt {
  const pair =
    cell.kind === "lesson"
      ? {
          system: lessonSystemPrompt(course, format),
          user: buildLessonPrompt(course, cell.id, format),
        }
      : {
          system: topicSystemPrompt(course, cell.id, format, practice),
          user: buildTopicPrompt(course, cell.id, format),
        };
  if (!inSpanish()) return pair;
  const system = instructionSystem("scriptWriter", pair.system);
  if (cell.kind === "lesson" || practice === "separate") return { ...pair, system };
  const { cue } = teachingPlanFor(course, cell).checks[0];
  const placement =
    cue.position === "last"
      ? "Cierra el segundo párrafo con una pregunta. Responde al inicio del tercer párrafo, nombrando el concepto."
      : "La penúltima oración del segundo párrafo es una pregunta. La última da la respuesta en una sola oración.";
  const user =
    pair.user +
    "\n- " +
    placement +
    " Usa ¿ y ?. Da los datos necesarios y deja que el estudiante piense antes de revelar la respuesta.";
  return { system, user };
}
