import { createHash } from "node:crypto";
import { INJECTION_PHRASE } from "../injection-phrase.ts";
import { inSpanish } from "../language.ts";

const PASSAGE_WORDS = 200;
const MIN_PAGE_WORDS = 150;
const MIN_SENTENCE_SHARE = 0.5;
const MIN_LANGUAGE_SHARE = 0.15;
const MIN_LINE_WORDS = 6;
const SENTENCE_WORDS = 8;

const ENGLISH = new Set(
  "the of and to in a is that for it as was with be by on not he she they this are or his her from at which but have an had were their been has its one all would there what when who will more if no out so said".split(
    " ",
  ),
);

const SPANISH = new Set(
  "el los las lo unos unas es fue eran sus más pero hay desde hasta cuando también donde sin nuestro puede han está están".split(
    " ",
  ),
);
const SHARED_ROMANCE = new Set(
  "de la en se que un a o no una al del y son su como con para por entre sobre".split(" "),
);

export interface CleanPage {
  readonly text: string;
  readonly suspect: boolean;
}

export function cleanPageText(raw: string): CleanPage {
  const hidden = /[\p{Default_Ignorable_Code_Point}\p{Cf}\u2800\u{E0000}-\u{E007F}]/gu;
  const visible = raw.replace(hidden, (c) => (c === "\u2800" ? " " : ""));
  const text = visible
    .normalize("NFC")
    .split("\n")
    .map((line) => line.replace(/[^\S\n]+/g, " ").trim())
    .filter((line) => line.length > 0)
    .join("\n");
  return { text, suspect: visible !== raw || INJECTION_PHRASE.test(text) };
}

const wordsOf = (text: string) => text.match(/[\p{L}\p{N}][\p{L}\p{N}'’-]*/gu) ?? [];
const isHeading = (line: string) => line.startsWith("# ");
const SENTENCE_END = /[.!?]["'’”)\]]?$/u;
const SPANISH_SENTENCE_END = /[.!?]["'’”»)\]]?$/u;

function countBodyWords(text: string, bilingual: boolean) {
  const ending = bilingual ? SPANISH_SENTENCE_END : SENTENCE_END;
  let total = 0;
  let inSentences = 0;
  let english = 0;
  let distinctive = 0;
  let spanishSpelling = false;
  let shared = 0;
  for (const raw of text.split("\n")) {
    const line = raw.trim();
    if (isHeading(line)) continue;
    spanishSpelling ||= bilingual && /[¿¡ñíó]/iu.test(line);
    const words = wordsOf(line);
    total += words.length;
    if (words.length >= SENTENCE_WORDS && ending.test(line)) inSentences += words.length;
    for (const word of words) {
      const lower = word.toLowerCase();
      english += Number(ENGLISH.has(lower));
      if (!bilingual) continue;
      distinctive += Number(SPANISH.has(lower));
      shared += Number(SHARED_ROMANCE.has(lower));
    }
  }
  const spanish = distinctive || spanishSpelling ? distinctive + shared : 0;
  return { total, inSentences, english, spanish };
}

export function unreadableReason(text: string): string | null {
  const bilingual = inSpanish();
  const { total, inSentences, english, spanish } = countBodyWords(text, bilingual);
  if (total < MIN_PAGE_WORDS) return `only ${total} words of text`;
  if (inSentences / total < MIN_SENTENCE_SHARE) return "mostly not sentences";
  if (english / total >= MIN_LANGUAGE_SHARE) return null;
  if (!bilingual) return "not in English";
  return spanish / total >= MIN_LANGUAGE_SHARE ? null : "not in English or Spanish";
}

export interface SplitPassage {
  readonly heading: string | null;
  readonly text: string;
  readonly suspect: boolean;
}

interface Chunk {
  readonly text: string;
  readonly words: number;
}

function chunksOf(line: string): Chunk[] {
  const count = wordsOf(line).length;
  if (count < MIN_LINE_WORDS) return [];
  if (count <= PASSAGE_WORDS * 2) return [{ text: line, words: count }];
  const pattern = inSpanish()
    ? /[^.!?]+[.!?]+["'’”»)\]]*\s*|[^.!?]+$/gu
    : /[^.!?]+[.!?]+["'’”)\]]*\s*|[^.!?]+$/gu;
  const sentences = line.match(pattern) ?? [line];
  const chunks: Chunk[] = [];
  let current = "";
  let words = 0;
  for (const sentence of sentences) {
    const length = wordsOf(sentence).length;
    if (current !== "" && words + length > PASSAGE_WORDS) {
      chunks.push({ text: current.trim(), words });
      current = "";
      words = 0;
    }
    current += sentence;
    words += length;
  }
  if (current.trim() !== "") chunks.push({ text: current.trim(), words });
  return chunks;
}

export function splitPassages(text: string): SplitPassage[] {
  const passages: SplitPassage[] = [];
  let heading: string | null = null;
  let current: string[] = [];
  let words = 0;
  let suspect = false;
  let headingSuspect = false;
  const flush = () => {
    if (current.length === 0) return;
    const body = current.join("\n");
    passages.push({
      heading,
      text: body,
      suspect: suspect || headingSuspect || INJECTION_PHRASE.test(body),
    });
    current = [];
    words = 0;
    suspect = false;
  };
  for (const raw of text.split("\n")) {
    const { text: line, suspect: flagged } = cleanPageText(raw);
    if (isHeading(line)) {
      flush();
      headingSuspect = flagged;
      heading = line.slice(2).trim() || null;
      continue;
    }
    for (const chunk of chunksOf(line)) {
      if (words + chunk.words > PASSAGE_WORDS) flush();
      words += chunk.words;
      suspect ||= flagged;
      current.push(chunk.text);
    }
  }
  flush();
  return passages;
}

export const fingerprintOf = (text: string) =>
  createHash("sha256").update(text.toLowerCase().replace(/\s+/g, " ").trim()).digest("hex");
