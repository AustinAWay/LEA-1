import type { ModelDriverName } from "../model/types.ts";
import { readJsonFile, writeJsonAtomic } from "../run/json-file.ts";

export interface WordTiming {
  w: string;
  s: number;
  e: number;
  ps?: number;
  pe?: number;
}

export interface WordsFile {
  id: string;
  sha: string;
  model: string;
  voice: string;
  language?: string;
  provider: string;
  driver?: ModelDriverName;
  emotion: string;
  duration: number;
  attempts: number;
  words: WordTiming[];
  snapped?: boolean;
}

export function round3(value: number): number {
  const scaled = value * 1000;
  const floor = Math.floor(scaled);
  const exactTie = scaled - floor === 0.5 && Number.isInteger(value * 16);
  if (exactTie) return (floor % 2 === 0 ? floor : floor + 1) / 1000;
  return Number(value.toFixed(3));
}

export const WORDS_SUFFIX = ".words.json";

export const audioPathFor = (wordsPath: string): string =>
  `${wordsPath.slice(0, -WORDS_SUFFIX.length)}.mp3`;

function isWord(value: unknown): value is WordTiming {
  if (typeof value !== "object" || value === null) return false;
  const word = value as Record<string, unknown>;
  return typeof word.w === "string" && typeof word.s === "number" && typeof word.e === "number";
}

export function asWordsFile(value: unknown, source: string): WordsFile {
  const file = value as Partial<WordsFile> | null;
  if (
    typeof file !== "object" ||
    file === null ||
    typeof file.duration !== "number" ||
    (file.language !== undefined && typeof file.language !== "string") ||
    !Array.isArray(file.words) ||
    !file.words.every(isWord)
  ) {
    throw new Error(`asWordsFile: ${source} is not a word-timing file`);
  }
  return file as WordsFile;
}

export const readWordsFile = (path: string): WordsFile => asWordsFile(readJsonFile(path), path);

export const writeWordsFile = (path: string, file: WordsFile): void => writeJsonAtomic(path, file);
