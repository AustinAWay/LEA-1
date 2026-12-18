import { inSpanish } from "../language.ts";
import type { ScriptCell } from "../run/scripts/script-cell.ts";

const PAUSE_AFTER_TOPIC_SEC = 0.8;
const PAUSE_AFTER_RECAP_SEC = 1.2;
const EXTRA_PAUSE_AT_UNIT_CHANGE_SEC = 1.5;
const TAIL_PAUSE_SEC = 2.0;
const LEAD_IN_SEC = 1.0;

export interface Segment {
  start: number;
  end: number;
  unit: number;
  unitTitle: string;
  title: string;
  n: number;
}

interface TimedSegment {
  segment: Segment;
  stem: string;
  leadSec: number;
  pauseSec: number;
}

const segmentTitle = (cell: ScriptCell): string =>
  cell.kind === "topic" ? cell.term : `${inSpanish() ? "Repaso" : "Recap"}: ${cell.term}`;

export function pauseAfter(cell: ScriptCell, next: ScriptCell | undefined): number {
  return (
    (cell.kind !== "topic" ? PAUSE_AFTER_RECAP_SEC : PAUSE_AFTER_TOPIC_SEC) +
    (next && next.unit !== cell.unit ? EXTRA_PAUSE_AT_UNIT_CHANGE_SEC : 0) +
    (next ? 0 : TAIL_PAUSE_SEC)
  );
}

export function planSegments(
  cells: readonly ScriptCell[],
  durationOf: (stem: string) => number,
  clipFps?: number,
): TimedSegment[] {
  const out: TimedSegment[] = [];
  let t = 0.0;
  cells.forEach((cell, i) => {
    const pause = pauseAfter(cell, clipFps ? undefined : cells[i + 1]);
    const leadSec = i === 0 || clipFps ? LEAD_IN_SEC : 0.0;
    const raw = leadSec + durationOf(cell.stem) + pause;
    const length = clipFps ? Math.ceil(raw * clipFps - 1e-7) / clipFps : raw;
    const pauseSec = pause + (length - raw);
    out.push({
      stem: cell.stem,
      leadSec,
      pauseSec,
      segment: {
        start: t,
        end: t + length,
        unit: cell.unit,
        unitTitle: cell.unitTitle,
        title: segmentTitle(cell),
        n: cell.n,
      },
    });
    t += length;
  });
  return out;
}

interface UnitChapter {
  unit: number;
  title: string;
  start: number;
  end: number;
}

export function unitChapters(segments: readonly Segment[]): UnitChapter[] {
  const units: UnitChapter[] = [];
  for (const s of segments) {
    const last = units.at(-1);
    if (last && last.unit === s.unit) last.end = s.end;
    else units.push({ unit: s.unit, title: s.unitTitle, start: s.start, end: s.end });
  }
  return units;
}

export function clock(seconds: number): string {
  const whole = Math.trunc(seconds);
  const sec = whole % 60;
  const minutes = Math.trunc(whole / 60);
  const mm = minutes % 60;
  const hh = Math.trunc(minutes / 60);
  return `${hh}:${String(mm).padStart(2, "0")}:${String(sec).padStart(2, "0")}`;
}

function metadataText(value: string) {
  return value.replace(/[\r\n\0]+/gu, " ").replace(/[\\;#=]/gu, "\\$&");
}

function chapterTitle(unit: number, title: string) {
  return `${inSpanish() ? "Unidad" : "Unit"} ${unit}: ${title}`;
}

export function ffMetadata(title: string, units: readonly UnitChapter[]): string {
  const lines = [";FFMETADATA1", `title=${metadataText(title)}`];
  for (const u of units) {
    lines.push(
      "[CHAPTER]",
      "TIMEBASE=1/1000",
      `START=${Math.trunc(u.start * 1000)}`,
      `END=${Math.trunc(u.end * 1000)}`,
      `title=${metadataText(chapterTitle(u.unit, u.title))}`,
    );
  }
  return `${lines.join("\n")}\n`;
}

export function chaptersText(units: readonly UnitChapter[]): string {
  return `${units.map((u) => `${clock(u.start)} ${chapterTitle(u.unit, u.title)}`).join("\n")}\n`;
}

export function transcriptMarkdown(
  title: string,
  segments: readonly Segment[],
  scriptOf: (n: number) => string,
): string {
  const transcript = inSpanish() ? "transcripción de la narración" : "narration transcript";
  const blocks = [`# ${title} (${transcript})`];
  let unit: number | null = null;
  for (const s of segments) {
    if (s.unit !== unit) {
      unit = s.unit;
      blocks.push(`## ${chapterTitle(s.unit, s.unitTitle)}`);
    }
    blocks.push(`### ${clock(s.start)} ${s.title}`, scriptOf(s.n).trim());
  }
  return `${blocks.join("\n\n")}\n`;
}
