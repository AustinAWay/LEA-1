const STAND_IN_MARK = "stand-in";

export const LOCAL_VOICE_IDS = { en: "en-us", es: "es-419" } as const;

const STAND_IN_VOICES: ReadonlySet<unknown> = new Set([
  STAND_IN_MARK,
  ...Object.values(LOCAL_VOICE_IDS),
]);

export type StandInPieceKind = "atom" | "script" | "audio" | "image" | "question";

export function isStandInPiece(
  kind: StandInPieceKind,
  row: Readonly<Record<string, unknown>>,
): boolean {
  if (kind === "audio") return STAND_IN_VOICES.has(row.voice);
  return row.checked_by === STAND_IN_MARK;
}
