import { z } from "zod";
import type { WordTiming } from "../../audio/words-file.ts";
import type { ScriptCell } from "../../run/scripts/script-cell.ts";
import { academicScene, diagramScene, sceneSchema, simpleScene } from "./scene-schema.ts";

interface PracticeTarget {
  readonly cue: number;
  readonly reveal: number;
  readonly sourceIds?: readonly string[];
}
export interface PracticeGap {
  readonly at: number;
  readonly seconds: number;
}

const position = z.number().int().positive().max(100000);

function schemas<S extends z.ZodType>(scene: S, atoms: z.ZodArray<typeof position>) {
  const shot = z.strictObject({
    word: position,
    atoms,
    reveal: position.optional(),
    scene,
  });
  const shotsSchema = z.strictObject({ shots: z.array(shot).min(1).max(96) });
  const part = shotsSchema.extend({
    id: z.string().trim().min(1).max(512),
    fingerprint: z.string().regex(/^[a-f0-9]{64}$/),
  });
  const storyboardSchema = z.strictObject({
    format: z.literal("motion-storyboard-v1"),
    parts: z.array(part).min(1).max(4096),
  });
  return { shotsSchema, storyboardSchema };
}

export const { shotsSchema, storyboardSchema: directedStoryboard } = schemas(
  sceneSchema,
  z.array(position).min(1).max(12),
);
export const { storyboardSchema: simpleBoard } = schemas(
  simpleScene,
  z.array(position).max(100000),
);
export const { storyboardSchema: academicBoard } = schemas(
  academicScene,
  z.array(position).min(1).max(12),
);
export const { shotsSchema: diagramShots, storyboardSchema: diagramBoard } = schemas(
  diagramScene,
  z.array(position).min(1).max(12),
);
export const storyboardSchema = z.union([
  directedStoryboard,
  simpleBoard,
  academicBoard,
  diagramBoard,
]);
export type Storyboard = z.infer<typeof storyboardSchema>;
export type SimpleBoard = z.infer<typeof simpleBoard>;
export type ShotSheet = z.infer<typeof shotsSchema> | z.infer<typeof diagramShots>;

export interface Fact {
  readonly id: string;
  readonly statement: string;
}
export interface Narration {
  readonly practice?: PracticeTarget;
  readonly pauses?: readonly PracticeGap[];
  readonly cell: ScriptCell;
  readonly script: string;
  readonly spokenScript?: string;
  readonly facts: readonly Fact[];
  readonly words: readonly WordTiming[];
  readonly duration: number;
  readonly fingerprint: string;
}
