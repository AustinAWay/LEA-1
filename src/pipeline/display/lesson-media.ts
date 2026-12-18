import type { ScriptSentence } from "../../../contracts/course/lesson-media.ts";
import { inSpanish } from "../language.ts";

export interface DisplayWord {
  readonly text: string;
  readonly start: number;
  readonly end: number;
}

export interface PlacedSentence extends ScriptSentence {
  readonly firstWord: number;
}

export interface SourceAtom {
  readonly id: string;
  readonly statement: string;
}

const WORD = /\S+/gu;
const wordCount = (text: string) => text.match(WORD)?.length ?? 0;
const SENTENCE_END = /(?<=[.!?…]["'”’»)\]]*)\s+(?=\S)/u;
const TERM = /[\p{L}\p{N}]+/gu;
const MIN_SHARED = 2;
const MIN_TERM_LENGTH = 3;
const STOP_WORDS = new Set(
  "the and for are but not you all any can had her was one our out has his how its may new now old see two way who did get him let say she too use that with have this will your from they know want been good much some time very when come here just like without long make many more only over such take than them well were what into also each most then these those which while where their there about after again other would could should because before being between through during under".split(
    " ",
  ),
);

const SPANISH_STOP_WORDS = new Set(
  "algo algún alguna algunos algunas ante antes aquí así cada como cómo con contra cual cuál cuando cuándo del desde donde dónde durante ella ellas ellos entre era eran esa esas ese esos esta está están estas este esto estos fue hace hasta hay las les los muy nos otra otras otro otros para pero por porque puede que qué quien quién sea ser sido sin sobre son sus también tan tener tiene toda todas todo todos tras una unas unos".split(
    " ",
  ),
);

export function displayWords(text: string): DisplayWord[] {
  return [...text.matchAll(WORD)].map((match) => ({
    text: match[0],
    start: match.index,
    end: match.index + match[0].length,
  }));
}

function normalized(text: string) {
  return text.normalize(inSpanish() ? "NFC" : "NFKD").toLowerCase();
}

function termsOf(text: string): Set<string> {
  const stopWords = inSpanish() ? SPANISH_STOP_WORDS : STOP_WORDS;
  const terms = normalized(text).match(TERM) ?? [];
  return new Set(terms.filter((term) => term.length >= MIN_TERM_LENGTH && !stopWords.has(term)));
}

function shared(a: ReadonlySet<string>, b: ReadonlySet<string>): number {
  let count = 0;
  for (const term of a) if (b.has(term)) count += 1;
  return count;
}

function sourcesOf(sentence: string, atoms: readonly { id: string; terms: Set<string> }[]) {
  const terms = termsOf(sentence);
  const scored = atoms.map((atom) => ({ id: atom.id, score: shared(terms, atom.terms) }));
  const best = Math.max(0, ...scored.map((atom) => atom.score));
  const enough = Math.min(MIN_SHARED, terms.size);
  if (best === 0 || best < enough) return [];
  return scored.filter((atom) => atom.score === best).map((atom) => atom.id);
}

export function scriptSentences(text: string, atoms: readonly SourceAtom[]): PlacedSentence[] {
  const indexed = atoms.map((atom) => ({ id: atom.id, terms: termsOf(atom.statement) }));
  const pieces = text
    .split("\n\n")
    .flatMap((paragraph) => paragraph.split(SENTENCE_END))
    .map((sentence) => sentence.trim())
    .filter((sentence) => sentence.length > 0);
  let firstWord = 0;
  return pieces.map((sentence) => {
    const placed = { text: sentence, atomIds: sourcesOf(sentence, indexed), firstWord };
    firstWord += wordCount(sentence);
    return placed;
  });
}

export interface ExhibitPlace {
  readonly shownAtWord: number;
  readonly stepAtWord: number[];
}

const bare = (word: string) =>
  word.normalize("NFC").replace(/^[^\p{L}\p{N}]+|[.,;:!?…"'”’»)\]]+$/gu, "");

function stepWord(words: readonly string[], step: string, from: number): number | null {
  const want = step.split(/\s+/u).filter(Boolean).map(bare);
  if (want.every((token) => token === "")) return null;
  for (let index = from; index + want.length <= words.length; index += 1) {
    if (want.every((token, offset) => words[index + offset] === token)) return index;
  }
  return null;
}

export function placeExhibit(
  sentences: readonly PlacedSentence[],
  atomIds: readonly string[],
  steps: readonly string[],
  display: string,
): ExhibitPlace {
  const found = sentences.findIndex((sentence) =>
    sentence.atomIds.some((id) => atomIds.includes(id)),
  );
  const at = Math.max(found, 0);
  const wordOf = (index: number) =>
    sentences[Math.min(index, sentences.length - 1)]?.firstWord ?? 0;
  const sentenceWord = wordOf(at);
  if (!steps.length) return { shownAtWord: sentenceWord, stepAtWord: [] };
  const words = (display.match(WORD) ?? []).map(bare);
  let from = sentenceWord;
  const stepAtWord = steps.map((step, index) => {
    const said = stepWord(words, step, from);
    const word = said ?? Math.max(wordOf(at + index), from);
    from = word;
    return word;
  });
  return { shownAtWord: stepAtWord[0] ?? sentenceWord, stepAtWord };
}

const plain = (word: string) => normalized(word).replace(/[^\p{L}\p{N}]/gu, "");

const IMAGE_WORDS = new Set(
  "image picture photo photograph illustration drawing drawn diagram timeline numbered fact facts course marking".split(
    " ",
  ),
);

const SPANISH_IMAGE_WORDS = new Set(
  "imagen foto fotografía ilustración dibujo dibujado diagrama cronología numerado numerados dato datos hecho hechos curso".split(
    " ",
  ),
);

export interface ImageSubject {
  readonly topicName: string;
  readonly alt: string;
  readonly shows: readonly SourceAtom[];
}

function firstContentWord(sentences: readonly ScriptSentence[]): number {
  let word = 0;
  for (const sentence of sentences) {
    if (sentence.atomIds.length > 0) return word;
    word += wordCount(sentence.text);
  }
  return 0;
}

export function imageWord(
  text: string,
  sentences: readonly ScriptSentence[],
  subject: ImageSubject,
): number {
  const named = termsOf(subject.topicName);
  const imageWords = inSpanish() ? SPANISH_IMAGE_WORDS : IMAGE_WORDS;
  const wanted = new Set(
    [subject.alt, ...subject.shows.map((atom) => atom.statement)]
      .flatMap((said) => [...termsOf(said)])
      .filter((term) => !named.has(term) && !imageWords.has(term)),
  );
  if (wanted.size) {
    let index = 0;
    for (const match of text.matchAll(WORD)) {
      if (wanted.has(plain(match[0]))) return index;
      index += 1;
    }
  }
  return firstContentWord(sentences);
}
