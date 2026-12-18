import type { WordTiming } from "../../audio/words-file.ts";
import { escapeMarkup } from "../../display/escape-markup.ts";
import { inSpanish } from "../../language.ts";
import type { Narration, Timeline } from "./timeline.ts";

const LINE_CHARACTERS = 42;
const CUE_CHARACTERS = 64;
const CUE_SECONDS = 4;
const PAUSE_SECONDS = 0.55;
const clause = /[,;:—]$/u;

function timeCode(seconds: number): string {
  const milliseconds = Math.round(seconds * 1000);
  const pad = (part: number) => (part < 10 ? `0${part}` : String(part));
  const hours = Math.floor(milliseconds / 3600000);
  const minutes = Math.floor(milliseconds / 60000) % 60;
  const secs = Math.floor(milliseconds / 1000) % 60;
  return `${pad(hours)}:${pad(minutes)}:${pad(secs)}.${String(milliseconds % 1000).padStart(3, "0")}`;
}

function escapeText(word: string) {
  return escapeMarkup(word.replace(/\s+/gu, " "), "caption");
}

function wrap(phrase: string) {
  if (phrase.length <= LINE_CHARACTERS) return escapeText(phrase);
  let split = -1;
  let width = Infinity;
  for (let i = 0; i < phrase.length; i++) {
    if (phrase[i] !== " ") continue;
    const widest = Math.max(i, phrase.length - i - 1);
    if (widest <= LINE_CHARACTERS && clause.test(phrase.slice(0, i))) {
      split = i;
      break;
    }
    if (widest < width) {
      split = i;
      width = widest;
    }
  }
  if (split < 0) return escapeText(phrase);
  return `${escapeText(phrase.slice(0, split))}\n${escapeText(phrase.slice(split + 1))}`;
}

interface Break {
  next: number;
  cues: number;
  singletons: number;
  interruptions: number;
  cost: number;
}

function prefer(a: Break, b: Break | undefined) {
  if (!b) return true;
  if (a.cues !== b.cues) return a.cues < b.cues;
  if (a.singletons !== b.singletons) return a.singletons < b.singletons;
  if (a.interruptions !== b.interruptions) return a.interruptions < b.interruptions;
  return a.cost < b.cost;
}

function fits(length: number, seconds: number) {
  return length <= CUE_CHARACTERS && seconds <= CUE_SECONDS;
}

function planBreaks(words: readonly WordTiming[], offset: number, cuts: ReadonlySet<number>) {
  const sentenceEnd = inSpanish() ? /[?!.…]["'”’»)\]]*$/u : /[?!.]$/u;
  const boundaries = words.map((word, i) => {
    const next = words[i + 1];
    return (
      !next ||
      cuts.has(offset + next.s) ||
      next.s - word.e > PAUSE_SECONDS ||
      sentenceEnd.test(word.w)
    );
  });
  const end: Break = { next: words.length, cues: 0, singletons: 0, interruptions: 0, cost: 0 };
  return words.reduceRight<Break[]>((plan, first, i) => {
    let length = 0;
    let j = i;
    for (let last = words[j]; last; last = words[j]) {
      const tail = plan[j + 1] ?? end;
      length += last.w.length + Number(j > i);
      const seconds = last.e - first.s;
      if (j > i && !fits(length, seconds)) break;
      const choice = {
        next: j + 1,
        cues: 1 + tail.cues,
        singletons: Number(j === i) + tail.singletons,
        interruptions: Number(!boundaries[j] && !clause.test(last.w)) + tail.interruptions,
        cost: (length / CUE_CHARACTERS) ** 2 + (seconds / CUE_SECONDS) ** 2 + tail.cost,
      };
      if (prefer(choice, plan[i])) plan[i] = choice;
      if (boundaries[j]) break;
      j++;
    }
    return plan;
  }, []);
}

function cueLines(words: readonly WordTiming[], offset: number, cuts: ReadonlySet<number>) {
  const lines: string[] = [];
  const breaks = planBreaks(words, offset, cuts);
  let i = 0;
  while (i < words.length) {
    const first = words[i];
    const next = breaks[i]?.next ?? words.length;
    const end = words[next - 1];
    if (!first || !end) break;
    const phrase = words
      .slice(i, next)
      .map((word) => word.w)
      .join(" ");
    const startTime = offset + first.s;
    const until = words[next]?.s ?? Number.POSITIVE_INFINITY;
    const endTime = offset + Math.min(until, Math.max(end.e + 0.12, first.s + 0.25));
    if (endTime > startTime)
      lines.push(`${timeCode(startTime)} --> ${timeCode(endTime)}\n${wrap(phrase)}`);
    i = next;
  }
  return lines;
}

export function webVtt(narrations: readonly Narration[], timeline: Timeline): string {
  const cuts = new Set(
    timeline.clips.flatMap((c) => (c.reveal === null ? [c.start] : [c.start, c.reveal])),
  );
  const lines = narrations.flatMap((n, i) => {
    const offset = timeline.narrationStarts[i];
    if (offset === undefined) throw new Error(`webVtt: missing segment for ${n.cell.id}`);
    return cueLines(n.words, offset, cuts);
  });
  return `WEBVTT\n\n${lines.join("\n\n")}\n`;
}
