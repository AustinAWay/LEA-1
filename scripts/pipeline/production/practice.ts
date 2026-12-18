import { scriptTokens } from "../../../src/pipeline/audio/take-check.ts";
import type { BankedQuestion } from "../../../src/pipeline/questions/bank.ts";
import { sha256 } from "../../../src/pipeline/run/inputs-hash.ts";
import type { Narration } from "../../../src/pipeline/video/motion/timeline.ts";
import { bankCard, cardFront, mediaLink, quizQuestion } from "./bank-cards.ts";
import type { playbackIndex } from "./clips.ts";
import type { measureTransfer } from "./transfer.ts";
import type { Attempt } from "./workspace.ts";

type Index = ReturnType<typeof playbackIndex>;
type Part = Index["parts"][number];
type Take = Pick<Narration, "words" | "script">;
type Result = Awaited<ReturnType<typeof measureTransfer>>[number];
export type Exam = readonly Pick<
  Result,
  "id" | "passed" | "support" | "atoms" | "answer" | "objective" | "question"
>[];
type Support = Result["support"][number];

interface Lesson {
  readonly parts: readonly (Pick<Part, "id" | "start" | "end"> & {
    readonly kind?: Part["kind"];
    readonly src?: string;
    readonly practice: null | Pick<
      NonNullable<Part["practice"]>,
      "cue" | "answer" | "feedback" | "sourceIds" | "questionAt" | "answerAt"
    >;
  })[];
  readonly facts: readonly { readonly id: string; readonly atom: string | null }[];
}

interface TextPractice {
  readonly parts: null;
  readonly facts: Lesson["facts"];
}

const seconds = (value: number) => Number(value.toFixed(3));
const LISTENING_CUE = /(?:^|[.!?]\s+)(?:escucha|oye|listen(?: to)?)\b/iu;

function clip(
  cell: string,
  from: number,
  to: number,
  kind: "quote" | "chapter" | "answer",
  src?: string,
) {
  if (from < 0 || !(to > from)) throw new Error(`practice: invalid time span for ${cell}`);
  return { cell, from: seconds(from), to: seconds(to), kind, media: mediaLink(from, to, src) };
}

function fromSpeech(s: Support, lesson: Lesson, takes: ReadonlyMap<string, Take>) {
  const part = lesson.parts.find((p) => p.id === s.cell);
  const take = takes.get(s.cell);
  if (
    !part ||
    !take ||
    s.scriptSha256 !== sha256(take.script) ||
    take.script.slice(s.start, s.end) !== s.quote
  )
    throw new Error("practice: evidence is detached from the screened transcript");
  const tokens = scriptTokens(s.quote);
  const starts = take.words.flatMap(({ w }, i) =>
    w === tokens[0] && tokens.every((v, j) => take.words[i + j]?.w === v) ? [i] : [],
  );
  const first = starts[0] ?? -1;
  const start = take.words[first],
    end = take.words[first + tokens.length - 1];
  if (starts.length !== 1 || !start || !end)
    return clip(s.cell, part.start, part.end, "chapter", part.src);
  return clip(s.cell, part.start + start.s, part.start + end.e, "quote", part.src);
}

function promptFor(
  take: Take | undefined,
  { cue, answer, questionAt: to, answerAt }: NonNullable<Lesson["parts"][number]["practice"]>,
  part: number,
  from: number,
  src?: string,
) {
  if (!take) throw new Error("practice: missing narration");
  const at = take.script.indexOf(cue);
  if (at <= 0) return { question: cue };
  const setup = take.script
    .slice(0, at)
    .split(/\n\s*\n/u)
    .at(-1)
    ?.trim();
  const words = (text: string) =>
    ` ${text
      .toLowerCase()
      .replace(/[^\p{L}\p{N}]+/gu, " ")
      .trim()} `;
  if (
    setup &&
    at === take.script.lastIndexOf(cue) &&
    !LISTENING_CUE.test(setup) &&
    !words(setup).includes(words(answer))
  )
    return { question: `${setup} ${cue}` };
  if (to >= answerAt) throw new Error(`practice: stimulus overlaps answer in part ${part}`);
  return {
    question: cue,
    stimulus: { part, from: seconds(from), to: seconds(to), ...(src && { src }) },
  };
}

function recall(lesson: Lesson, takes: ReadonlyMap<string, Take>) {
  return lesson.parts.flatMap(({ id: cell, start, end, practice: p, src }, i) =>
    p
      ? [
          {
            id: `r${i + 1}`,
            type: "retrieval" as const,
            prompt: promptFor(takes.get(cell), p, i + 1, start, src),
            answer: p.answer,
            feedback: p.feedback,
            sourceIds: p.sourceIds,
            checkpoint: seconds(p.questionAt),
            review: [clip(cell, p.answerAt, end, "answer", src)],
          },
        ]
      : [],
  );
}

function application(
  lesson: Lesson | TextPractice,
  exam: Exam,
  takes: ReadonlyMap<string, Take>,
  bank: readonly BankedQuestion[],
) {
  const ids = new Map(lesson.facts.map((f) => [f.atom, f.id]));
  const sourceId = (atom: string) => {
    const id = ids.get(atom);
    if (!id) throw new Error(`practice: unknown tested claim ${atom}`);
    return id;
  };
  const transfer = exam.map((item, i) => {
    if (!item.passed || !item.support.length)
      throw new Error("practice: cannot publish a failed assessment");
    return {
      id: `q${i + 1}`,
      type: "transfer" as const,
      prompt: { question: item.question },
      answer: item.answer,
      feedback: item.support.map((s) => s.quote).join(" "),
      task: item.id,
      objective: item.objective,
      sourceIds: item.atoms.map(sourceId),
      review: lesson.parts ? item.support.map((s) => fromSpeech(s, lesson, takes)) : [],
    };
  });
  const topics = new Map(lesson.parts?.filter((p) => p.kind !== "recap").map((p) => [p.id, p]));
  const practice = bank.map(({ draft }, i) => {
    const sourceIds = [...new Set(draft.plan.atomIds.map(sourceId))];
    const cells = new Set(
      sourceIds.map((id) => {
        const cell = id.replace(/#[1-9]\d*$/u, "");
        if (cell === id) throw new Error(`practice: invalid topic source ${id}`);
        return cell;
      }),
    );
    const review = !lesson.parts
      ? []
      : [...cells].map((cell) => {
          const part = topics.get(cell);
          if (!part) throw new Error(`practice: missing topic chapter ${cell}`);
          return clip(cell, part.start, part.end, "chapter", part.src);
        });
    return { id: `b${i + 1}`, ...bankCard(draft), sourceIds, review };
  });
  return [...transfer, ...practice];
}

function field(value: string) {
  const cell = value.replace(/\s+/gu, " ").trim();
  return /^[=+@#-]/u.test(cell) ? `'${cell}` : cell;
}

export function makeDeck(
  lesson: Lesson | TextPractice,
  exam: Exam,
  takes: ReadonlyMap<string, Take>,
  bank: readonly BankedQuestion[] = [],
) {
  const recallCards = lesson.parts ? recall(lesson, takes) : [];
  const cards = [...recallCards, ...application(lesson, exam, takes, bank)];
  const available = new Set(lesson.facts.map((f) => f.id));
  for (const card of cards) {
    if (!card.sourceIds.length || card.sourceIds.some((id) => !available.has(id)))
      throw new Error(`practice: missing source for ${card.id}`);
  }
  const entries = cards.map(({ prompt, ...solution }) => {
    const item = quizQuestion.parse({ id: solution.id, type: solution.type, ...prompt });
    const row = [field(cardFront(item)), field(`${solution.answer} ${solution.feedback}`)].join(
      "\t",
    );
    return { item, solution, row };
  });
  return {
    questions: entries.map(({ item }) => item),
    answers: entries.map(({ solution }) => solution),
    tsv: entries.map(({ row }) => `${row}\n`).join(""),
  };
}

function localPractice(index: Index): Lesson {
  const parts = index.parts.map((part) => {
    const { practice, media } = part;
    if (!media) return part;
    const { src, offset } = media;
    return {
      ...part,
      src,
      start: part.start - offset,
      end: part.end - offset,
      practice: practice && {
        ...practice,
        questionAt: practice.questionAt - offset,
        answerAt: practice.answerAt - offset,
      },
    };
  });
  return { parts, facts: index.facts };
}

export function exportPractice(
  run: Attempt,
  index: Index | TextPractice,
  exam: Exam,
  narrations: readonly Narration[],
  bank: readonly BankedQuestion[] = [],
) {
  const takes = new Map(narrations.map((n) => [n.cell.id, n]));
  const deck = makeDeck(index.parts ? localPractice(index) : index, exam, takes, bank);
  run.output.write("lesson.questions.json", deck.questions);
  run.output.write("lesson.solutions.json", deck.answers);
  run.output.writeText("lesson.cards.tsv", deck.tsv);
  run.output.log(
    `practice: ${deck.questions.length} questions, ${exam.length} held out during writing`,
  );
}
