import { readFileSync } from "node:fs";
import { join } from "node:path";
import { scriptTokens } from "../../audio/take-check.ts";
import { readWordsFile } from "../../audio/words-file.ts";
import type { Course } from "../../course/types.ts";
import { toSpoken } from "../../display/normalize.ts";
import {
  courseLexicon,
  inlinePronunciations,
  type LexiconEntry,
} from "../../display/pronunciation.ts";
import { inSpanish } from "../../language.ts";
import { sha256 } from "../../run/inputs-hash.ts";
import type { ScriptCell } from "../../run/scripts/script-cell.ts";
import { bindNarration, type Fact, type Narration } from "./timeline.ts";

function termsFor(statements: readonly string[], id: string) {
  return statements.map((statement, i) => ({ id: `${id}#${i + 1}`, statement }));
}

function factsFor(course: Course, cell: ScriptCell): Fact[] {
  if (cell.kind === "topic") {
    const topic = course.topicById.get(cell.id);
    if (!topic || course.lessonOfTopic.get(cell.id)?.id !== cell.lesson) {
      throw new Error(`loadNarration: unknown topic ${cell.id} in ${cell.lesson}`);
    }
    const own = termsFor(topic.atoms, cell.id);
    const beat = topic.closing;
    if (beat.mode !== "contrast" || beat.compareWith === cell.id) return own;
    const partner = course.topicById.get(beat.compareWith);
    if (!partner) throw new Error(`loadNarration: missing contrast partner for ${cell.id}`);
    return [...own, ...termsFor(partner.atoms, partner.id)];
  }
  const lesson = course.lessonById.get(cell.id);
  if (!lesson) throw new Error(`loadNarration: unknown recap ${cell.id}`);
  const members = lesson.topics.flatMap((t) => termsFor(t.atoms, t.id));
  const covered = new Set(members.map((f) => f.statement));
  return [
    ...termsFor(lesson.atoms, lesson.id).filter((f) => !covered.has(f.statement)),
    ...members,
  ];
}

export function sameWord(expected: string, actual: string | undefined) {
  return expected === actual || (inSpanish() && expected.normalize() === actual?.normalize());
}

function sameWords(script: string, actual: readonly string[]) {
  const tokens = scriptTokens(script);
  return actual.length === tokens.length && actual.every((w, i) => sameWord(w, tokens[i]));
}

function matchingScript(
  script: string,
  actual: readonly string[],
  lexicon: readonly LexiconEntry[],
) {
  if (sameWords(script, actual)) return script;
  const { problems, spoken } = toSpoken(script, lexicon);
  if (problems.length) return null;
  if (sameWords(spoken, actual)) return spoken;
  const inline = inlinePronunciations(spoken, lexicon);
  return sameWords(inline, actual) ? inline : null;
}

export function matchesTake(
  script: string,
  actual: readonly string[],
  lexicon: readonly LexiconEntry[],
) {
  return matchingScript(script, actual, lexicon) !== null;
}

export function checkCell(cell: ScriptCell) {
  if (!/^[\p{L}\p{N}][\p{L}\p{M}\p{N}._ -]*$/u.test(cell.stem) || cell.stem.length > 220) {
    throw new Error(`loadNarration: invalid file stem for ${cell.id}`);
  }
  if (
    !cell.id.trim() ||
    !cell.term?.trim() ||
    !cell.unitTitle?.trim() ||
    !Number.isInteger(cell.unit) ||
    !Number.isInteger(cell.n)
  ) {
    throw new Error(`loadNarration: missing title or position in ${cell.id}`);
  }
}

interface NarrationInput {
  readonly course: Course;
  readonly cells: readonly ScriptCell[];
  readonly audioDir: string;
  readonly scriptsDir: string;
}

export function loadNarrations(input: NarrationInput): Narration[] {
  const { course, cells, audioDir, scriptsDir } = input;
  const lexicon = courseLexicon(course.file);
  if (!cells.length) throw new Error("loadNarrations: no selected script");
  return cells.map((cell) => {
    checkCell(cell);
    const facts = factsFor(course, cell);
    const script = readFileSync(join(scriptsDir, `${cell.stem}.txt`), "utf8").trim();
    if (cell.screenedScriptSha256 !== undefined && cell.screenedScriptSha256 !== sha256(script)) {
      throw new Error(`loadNarrations: ${cell.id} changed after screening`);
    }
    const take = readWordsFile(join(audioDir, `${cell.stem}.words.json`));
    const language = inSpanish() ? "es" : "en";
    if (take.language !== undefined && take.language.toLowerCase().split("-")[0] !== language)
      throw new Error(
        `loadNarrations: incorrect voice language for ${cell.id}, expected ${language}`,
      );
    const spokenScript = matchingScript(
      script,
      take.words.map((w) => w.w),
      lexicon,
    );
    if (take.id !== cell.stem || spokenScript === null) {
      throw new Error(
        `loadNarrations: mismatched narration for ${cell.id}. Regenerate timings using this narration.`,
      );
    }
    const narration = bindNarration(cell, script, facts, take);
    return language === "es" && spokenScript !== script
      ? { ...narration, spokenScript }
      : narration;
  });
}
