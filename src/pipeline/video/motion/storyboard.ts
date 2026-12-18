import { z } from "zod";
import { inSpanish } from "../../language.ts";
import { calculations } from "./calculation.ts";
import { FPS, frameCount } from "./frames.ts";
import { reservePractice } from "./practice.ts";
import {
  academicBoard,
  assembleTimeline,
  diagramBoard,
  directedStoryboard,
  type Narration,
  simpleBoard,
  storyboardSchema,
  type Timeline,
} from "./timeline.ts";

export function shotBrief(narration: Narration) {
  return {
    id: narration.cell.id,
    fingerprint: narration.fingerprint,
    topic: narration.cell.term,
    type: narration.cell.kind,
    ...(inSpanish() && { language: "es" }),
    seconds: narration.duration,
    ...(narration.practice && { requiredRetrieval: narration.practice }),
    script: narration.script,
    facts: narration.facts.map((f, i) => ({ number: i + 1, ...f })),
    words: narration.words.map(({ w, s }, i) => ({ word: i + 1, text: w, seconds: s })),
  };
}

const spanishConstraints = {
  common: [
    "Escribe en español los títulos, las etiquetas, las explicaciones, las preguntas y las respuestas. Conserva los nombres propios, los símbolos y el código.",
    "Entrega una parte por guion. Copia los campos id y fingerprint sin cambios.",
    "Numera las palabras a partir de 1 y en orden estrictamente creciente. Empieza cada parte en la palabra 1.",
    "Cita en atoms los números locales de los hechos. Usa solo las afirmaciones suministradas y los ejemplos narrados.",
    "Usa reveal solo en los turnos de práctica, al oír la primera palabra de la respuesta y antes del siguiente plano.",
  ],
  diagram: [
    "Crea cada panel con términos de la narración y, si hace falta, un símbolo. Usa un segundo panel para mostrar un cambio o una diferencia.",
    "Sincroniza cada cambio con una palabra del plano. Numera los términos de cada panel a partir de 1.",
    "Para mostrar una respuesta, usa un panel aparte en answer y señala en reveal la palabra correspondiente. No combines answer con change.",
  ],
  academic: [
    "Usa una ilustración PNG local por panel. Empieza con un ejemplo concreto. Añade un segundo panel solo si la narración introduce una comparación.",
    "Usa pocas palabras de la narración en cada título. Reserva el texto editable para el concepto o el ejemplo. No incrustes etiquetas en las imágenes.",
    "Oculta la respuesta hasta que se pronuncie. Usa el movimiento solo para mostrar un cambio en el ejemplo.",
  ],
  standard: [
    "En una escena de tipo overlap, usa etiquetas distintas para los dos grupos. Incluye los elementos compartidos en ambos totales.",
    "Indica la palabra de cada punto de la ruta, incluido el primero, contando desde 1. Todos los puntos deben quedar dentro del plano. No inventes velocidades ni duraciones.",
    "Los tiempos del trayecto aumentan a partir de cero. Usa route antes de pedir una predicción y totals después de la respuesta.",
    "Usa = para resultados exactos y ≈ para decimales o porcentajes redondeados en los cálculos paso a paso.",
  ],
  close:
    "Deja tiempo para leer cada gráfico. Usa solo las etiquetas necesarias para explicar el cambio.",
};

const englishConstraints = {
  common: [
    "Return one part per script. Copy each id and fingerprint verbatim.",
    "Use 1-based word positions in strictly increasing order. Begin every part at word 1.",
    "Cite local fact numbers in atoms. Use only supplied claims and their narrated examples.",
    "In retrieval scenes, reveal the answer when its first word starts, before the next shot. Hide it in all other scenes.",
  ],
  diagram: [
    "Build each panel from the narrated terms and an optional symbol. Use a second panel to show a change or contrast.",
    "Time each change to a word inside the shot. Number the terms of each panel starting at one.",
    "An answer must have a separate board and a matching reveal. Do not combine an answer with a change.",
  ],
  academic: [
    "Use one local PNG illustration per panel. Start with a concrete example. Use a second panel only when the narrator introduces a comparison.",
    "Keep headings to a few spoken words. Reserve native text for the concept or the example. Avoid embedding labels in artwork.",
    "Keep the answer hidden until its spoken word. Use motion only to demonstrate a change in the example.",
  ],
  standard: [
    "For overlap scenes, label the two groups distinctly. Both totals must include the shared count.",
    "Route points use 1-based words for each position, including the first. Keep them inside the shot. Never invent speeds or durations.",
    "Journey times increase from zero. Use route before a prediction and totals after the answer.",
    "Use = for exact results and ≈ for rounded decimals or percentages in worked steps.",
  ],
  close:
    "Give each graphic enough reading time. Label only what a viewer needs to follow the change.",
};

export function motionBrief(
  narrations: readonly Narration[],
  style: "simple" | "detailed" | "academic" | "diagram" = "detailed",
) {
  const schema = {
    simple: simpleBoard,
    detailed: directedStoryboard,
    academic: academicBoard,
    diagram: diagramBoard,
  }[style];
  const rules = inSpanish() ? spanishConstraints : englishConstraints;
  const layout = style === "simple" || style === "detailed" ? "standard" : style;
  return {
    format: "motion-brief-v1",
    target: z.toJSONSchema(schema, {
      target: "draft-7",
    }),
    constraints: [...rules.common, ...rules[layout], rules.close],
    parts: narrations.map(shotBrief),
  };
}

function checkRouteFrames(c: Timeline["clips"][number], endFrame: number, ref: string) {
  if (c.routeStops) {
    const frames = c.routeStops.map((t) =>
      Math.ceil((c.start + t * (c.speechEnd - c.start)) * FPS),
    );
    if (new Set(frames).size !== frames.length || frames.some((f) => f >= endFrame))
      throw new Error(`${ref} has no visible frame for a route cue`);
  }
}

function inspectTimeline(timeline: Timeline) {
  const warnings: string[] = [];
  const count = frameCount(timeline);
  for (const [i, c] of timeline.clips.entries()) {
    const ref = `${c.cell} shot ${i + 1}`;
    const firstFrame = Math.ceil(c.start * FPS);
    const endFrame = Math.min(count, Math.ceil(c.end * FPS));
    if (firstFrame >= endFrame) throw new Error(`${ref} has no visible frame`);
    checkRouteFrames(c, endFrame, ref);
    if (c.reveal !== null) {
      const revealFrame = Math.ceil(c.reveal * FPS);
      if (revealFrame <= firstFrame || revealFrame >= endFrame)
        throw new Error(`${ref} has no visible question or answer`);
      if (c.reveal - c.start < 2 || c.end - c.reveal < 1)
        warnings.push(`${ref} leaves little time for recall or feedback`);
    }
    if (c.end - c.start < 1.5) warnings.push(`${ref} is shorter than 1.5 seconds`);
  }
  return warnings;
}

export function compileStoryboard(
  takes: readonly Narration[],
  raw: unknown,
  thinkSeconds = 0,
  separate = false,
) {
  const board = storyboardSchema.parse(raw);
  const clipFps = separate ? FPS : undefined;
  const original = assembleTimeline(takes, board, clipFps);
  const narrations = reservePractice(takes, board, thinkSeconds);
  const timeline = narrations.some((n) => n.pauses?.length)
    ? assembleTimeline(narrations, board, clipFps)
    : original;
  const cited = new Set(timeline.clips.flatMap((c) => c.sources));
  const facts = new Set(narrations.flatMap((n) => n.facts.map((fact) => fact.id)));
  const report = {
    scripts: narrations.length,
    shots: timeline.clips.length,
    kinds: [...new Set(timeline.clips.map((c) => c.scene.kind))],
    questions: timeline.clips.filter((c) => c.reveal !== null).length,
    facts: facts.size,
    cited: cited.size,
    uncited: [...facts].filter((id) => !cited.has(id)),
    addedSilence: separate
      ? narrations.reduce(
          (sum, n) => sum + (n.pauses?.reduce((time, p) => time + p.seconds, 0) ?? 0),
          0,
        )
      : timeline.duration - original.duration,
    seconds: timeline.duration,
    frames: frameCount(timeline),
    fps: FPS,
    chapters: timeline.chapters.length,
    calculations: calculations(timeline.clips),
    warnings: inspectTimeline(timeline),
  };
  return { narrations, board, timeline, report };
}

export type MotionPlan = ReturnType<typeof compileStoryboard>;
