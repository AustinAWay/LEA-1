import { scriptTokens } from "../../audio/take-check.ts";
import type { CourseTopic } from "../../course/types.ts";
import { scriptSentences } from "../../display/lesson-media.ts";
import { inSpanish } from "../../language.ts";
import type { TeachingPlan } from "../../prompts/assessment/teaching-plan.ts";
import { sameWord } from "./narration.ts";
import type { Narration, SimpleBoard } from "./timeline.ts";

const holdSeconds = 4;
const maxText = 144;
type CaptionPlan = Pick<TeachingPlan, "cell" | "steps" | "checks">;

function paragraphSources(n: Narration, plan?: CaptionPlan) {
  if (!plan || plan.cell.id !== n.cell.id) return [];
  const { spokenScript = n.script } = n;
  const paragraphs = spokenScript.split(/\n\s*\n/u);
  if (paragraphs.length !== plan.steps.length) return [];
  const facts = new Map(n.facts.map((f) => [f.id, f.statement]));
  const indices: string[][] = [];
  const { answer, feedback } = plan.checks[0];
  for (const [i, paragraph] of paragraphs.entries()) {
    const step = plan.steps[i];
    if (!step || step.paragraph !== i + 1) return [];
    const ids = step.sources.length
      ? step.sources
          .filter((s) => s.role !== "misconception" && facts.get(s.id) === s.statement)
          .map((s) => s.id)
      : [answer, feedback]
          .filter((t) => t.paragraph === step.paragraph)
          .flatMap((t) => t.sourceIds)
          .filter((id) => facts.has(id));
    for (const word of scriptTokens(paragraph)) {
      if (!sameWord(word, n.words[indices.length]?.w)) return [];
      indices.push(ids);
    }
  }
  return indices.length === n.words.length ? indices : [];
}

function focus(text: string, term: string, example: string | undefined) {
  if (text.length <= 72) return text;
  if (example && example.length <= 72) {
    const start = text.toLowerCase().indexOf(example.toLowerCase());
    if (start >= 0) return text.slice(start, start + example.length);
  }
  return text.length <= maxText ? text : term;
}

function sentences({ words, practice, facts }: Narration) {
  const text = (from: number, to?: number) =>
    words
      .slice(from, to)
      .map((w) => w.w)
      .join(" ");
  const cue = practice ? practice.cue - 1 : words.length;
  const reveal = practice ? practice.reveal - 1 : words.length;
  const before = scriptSentences(text(0, cue), facts);
  const after = scriptSentences(text(reveal), facts).map((s) => ({
    ...s,
    firstWord: s.firstWord + reveal,
  }));
  return { parts: [...before, ...after], question: text(cue, reveal), cue, reveal };
}

type SimpleShot = SimpleBoard["parts"][number]["shots"][number];

function instruction({ cell, facts }: Narration, atoms: number[], text: string) {
  if (atoms.length) return { atoms, text };
  if (inSpanish()) return { atoms, text: cell.term };
  const statement = cell.definition ?? cell.lessonStatement;
  const index = facts.findIndex((f) => f.statement === statement);
  return index >= 0 && statement.length <= 112
    ? { atoms: [index + 1], text: statement }
    : { atoms: [], text: cell.term };
}

function hold(last: SimpleShot, text: string, atoms: number[], term: string) {
  const pair = `${last.scene.text} ${text}`;
  if (
    !last.reveal &&
    last.atoms.length &&
    atoms.length &&
    last.scene.text !== term &&
    last.scene.text !== text &&
    /[.!?…]["'”’»)\]]*$/u.test(last.scene.text) &&
    pair.length <= maxText
  )
    last.scene.text = pair;
  last.atoms = [...new Set([...last.atoms, ...atoms])];
}

function sourceNumbers(
  n: Narration,
  matches: readonly string[],
  paragraph: readonly string[] | undefined,
  isAnswer: boolean,
) {
  const ids = new Set(matches.length ? matches : paragraph);
  if (isAnswer) for (const id of n.practice?.sourceIds ?? []) ids.add(id);
  return n.facts.flatMap((f, j) => (ids.has(f.id) ? [j + 1] : []));
}

function sameText(shot: SimpleShot, text: string) {
  return !shot.reveal && shot.scene.text === text;
}

function simplePart(n: Narration, example: string | undefined, plan?: CaptionPlan) {
  const { cell, words, practice, fingerprint } = n;
  const shots: SimpleShot[] = [];
  const byWord = paragraphSources(n, plan);
  const at = (i: number) => words[i]?.s ?? n.duration;
  const { parts, question, cue, reveal } = sentences(n);
  let previous = -Infinity;
  for (const part of parts) {
    const { firstWord: i, atomIds } = part;
    const atoms = sourceNumbers(n, atomIds, byWord[i], i === reveal);
    const last = shots.at(-1);
    const end = i < cue ? at(cue) : n.duration;
    if (practice && i === reveal) {
      shots.push({
        word: practice.cue,
        reveal: practice.reveal,
        atoms,
        scene: { kind: "simple", text: question, answer: part.text },
      });
    } else if (last && (at(i) - previous < holdSeconds || end - at(i) < 2)) {
      hold(last, part.text, atoms, cell.term);
      continue;
    } else {
      const point = instruction(n, atoms, focus(part.text, cell.term, example));
      if (last && sameText(last, point.text)) {
        hold(last, point.text, point.atoms, cell.term);
        continue;
      }
      shots.push({ word: i + 1, atoms: point.atoms, scene: { kind: "simple", text: point.text } });
    }
    previous = at(i);
  }
  return { id: cell.id, fingerprint, shots };
}

export function simpleStoryboard(
  narrations: readonly Narration[],
  topics: ReadonlyMap<string, Pick<CourseTopic, "example">>,
  plans?: ReadonlyMap<string, CaptionPlan>,
): SimpleBoard {
  const parts = narrations.map((n) =>
    simplePart(n, topics.get(n.cell.id)?.example?.label, plans?.get(n.cell.id)),
  );
  return { format: "motion-storyboard-v1", parts };
}
