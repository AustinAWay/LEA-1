import { matchingBlocks, opcodes } from "./sequence-matcher.ts";
import { normToken } from "./take-check.ts";
import { round3, type WordTiming } from "./words-file.ts";

export interface HeardWord {
  word: string;
  start: number;
  end: number;
}

interface SpotcheckRow {
  id: string;
  words: number;
  heard_match: number;
  median_onset_diff_s: number;
  onsets_over_350ms_off: number;
  differences: Array<[script: string, heard: string]>;
  ok: boolean;
}

const MIN_HEARD_RATIO = 0.93;
const MAX_MEDIAN_DRIFT_SEC = 0.06;
const OUTLIER_SEC = 0.35;

const heardToken = (word: string): string => normToken(word).replaceAll("'", "");

export function median(values: readonly number[]): number {
  if (values.length === 0) return Number.NaN;
  const sorted = [...values].sort((x, y) => x - y);
  const mid = Math.trunc(sorted.length / 2);
  const upper = sorted[mid] ?? Number.NaN;
  return sorted.length % 2 ? upper : ((sorted[mid - 1] ?? Number.NaN) + upper) / 2;
}

export function compareHeard(
  id: string,
  script: readonly WordTiming[],
  heard: readonly HeardWord[],
): SpotcheckRow {
  const a = script.map((w) => heardToken(w.w));
  const b = heard.map((w) => heardToken(w.word));
  const blocks = matchingBlocks(a, b);
  const drift: number[] = [];
  for (const [ai, bj, size] of blocks) {
    for (let k = 0; k < size; k += 1) {
      drift.push((heard[bj + k]?.start ?? 0) - (script[ai + k]?.s ?? 0));
    }
  }
  const ratio = a.length ? drift.length / a.length : 0;
  const mid = median(drift);
  const off = drift.filter((x) => Math.abs(x - mid) > OUTLIER_SEC).length;
  const differences = opcodes(a, b, blocks)
    .filter(([tag]) => tag !== "equal")
    .map(([, x1, x2, y1, y2]): [string, string] => [
      a.slice(x1, x2).join(" "),
      b.slice(y1, y2).join(" "),
    ]);
  return {
    id,
    words: a.length,
    heard_match: round3(ratio),
    median_onset_diff_s: Number.isNaN(mid) ? mid : round3(mid),
    onsets_over_350ms_off: off,
    differences,
    ok: ratio >= MIN_HEARD_RATIO && Math.abs(mid) < MAX_MEDIAN_DRIFT_SEC,
  };
}

export function spotcheckLine(row: SpotcheckRow): string {
  const preview = JSON.stringify(row.differences.slice(0, 4));
  return `${row.ok ? "OK  " : "FAIL"} ${row.id} ${(row.heard_match * 100).toFixed(1)}% of words heard in order; median onset difference ${Math.round(row.median_onset_diff_s * 1000)} ms; ${row.onsets_over_350ms_off} onsets more than 350 ms from that; differences: ${preview}`;
}
