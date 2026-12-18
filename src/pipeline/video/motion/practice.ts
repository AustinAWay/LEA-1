import { scriptTokens } from "../../audio/take-check.ts";
import type { WordTiming } from "../../audio/words-file.ts";
import { toSpoken } from "../../display/normalize.ts";
import { inlinePronunciations, type LexiconEntry } from "../../display/pronunciation.ts";
import { sameWord } from "./narration.ts";
import type { Narration, PracticeGap, Storyboard } from "./timeline.ts";

type Exchange = { readonly cue: string; readonly answer: string };
function positions(cue: string, answer: string, words: readonly WordTiming[]) {
  const question = scriptTokens(cue);
  const response = scriptTokens(answer);
  if (!question.length || !response.length) return [];
  const tokens = [...question, ...response];
  return words.flatMap((_, i) => {
    if (!tokens.every((text, j) => sameWord(text, words[i + j]?.w))) return [];
    return [{ cue: i + 1, reveal: i + 1 + question.length }];
  });
}

export function locatePractice(n: Narration, exchange: Exchange, lexicon: readonly LexiconEntry[]) {
  const { cue, answer } = exchange;
  const normalized = [cue, answer].map((text) => toSpoken(text, lexicon).spoken);
  const [a = "", b = ""] = normalized;
  const readings = [
    [cue, answer],
    [a, b],
    [inlinePronunciations(a, lexicon), inlinePronunciations(b, lexicon)],
  ];
  for (const [first = "", second = ""] of readings) {
    const matches = positions(first, second, n.words);
    if (matches.length === 1 && matches[0]) return matches[0];
  }
  throw new Error(`locatePractice: ambiguous or missing spoken answer in ${n.cell.id}`);
}

function retime(n: Narration, reveals: ReadonlySet<number>, minimum: number): Narration {
  if (n.pauses?.length) throw new Error("retime: supply the original take");
  let delay = 0;
  const pauses: PracticeGap[] = [];
  const words = n.words.map((word, i) => {
    const prev = n.words[i - 1];
    if (reveals.has(i + 1) && prev) {
      const gap = Math.max(0, word.s - prev.e);
      const seconds = minimum - gap;
      if (seconds > 0.001) {
        pauses.push({ at: word.s - gap / 2, seconds });
        delay += seconds;
      }
    }
    return { ...word, s: word.s + delay, e: word.e + delay };
  });
  return pauses.length ? { ...n, words, pauses, duration: n.duration + delay } : n;
}

export function reservePractice(
  narrations: readonly Narration[],
  board: Storyboard,
  minimum: number,
) {
  if (!Number.isFinite(minimum) || minimum < 0 || minimum > 15)
    throw new Error("The minimum thinking interval must be between 0 and 15 seconds");
  const sheets = new Map(board.parts.map((p) => [p.id, p.shots]));
  return narrations.map((n) => {
    const shots = sheets.get(n.cell.id) ?? [];
    const target = n.practice;
    const retrievals = shots.filter((shot) => "answer" in shot.scene);
    if (
      target &&
      !retrievals.some((shot) => shot.word <= target.cue && shot.reveal === target.reveal)
    )
      throw new Error(
        `${n.cell.id} requires a retrieval shot by word ${target.cue} with reveal at word ${target.reveal}`,
      );
    if (!minimum || !retrievals.length) return n;
    const reveals = new Set(retrievals.flatMap((shot) => shot.reveal ?? []));
    return retime(n, reveals, minimum);
  });
}
