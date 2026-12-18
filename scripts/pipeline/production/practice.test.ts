import { expect, it } from "vitest";
import { sha256 } from "../../../src/pipeline/run/inputs-hash.ts";
import { type Exam, makeDeck } from "./practice.ts";

const quote = "Divide distance by time.";
const cue = "What is the speed?";
const setup = "A cyclist covers ten miles in two hours.";
const answer = "Five miles per hour.";
const script = `${quote}\n\n${setup} ${cue} ${answer}\n\nCheck the units.`;
const take = {
  script,
  words: script.split(/\s+/u).map((w, i) => ({ w, s: i * 0.5, e: i * 0.5 + 0.3 })),
};
const takes = new Map([["part", take]]);
const part = {
  id: "part",
  start: 6,
  end: 20,
  practice: {
    cue,
    answer,
    feedback: "Check the units.",
    sourceIds: ["part#1"],
    questionAt: 12,
    answerAt: 17,
  },
};
const lesson = { parts: [part], facts: [{ id: "part#1", atom: "a-1" }] };
const task = {
  id: "hidden",
  question: "A train goes three miles in a minute. Find its speed.",
  answer: "Three miles per minute.",
  objective: "o1",
  passed: true,
  atoms: ["a-1"],
  support: [{ cell: "part", scriptSha256: sha256(script), quote, start: 0, end: quote.length }],
} satisfies Exam[number];

it("exports a text-only assessment without requiring speech or linking to an absent video", () => {
  const deck = makeDeck({ parts: null, facts: lesson.facts }, [task], new Map());
  expect(deck.questions).toEqual([{ id: "q1", type: "transfer", question: task.question }]);
  expect(deck.answers).toMatchObject([{ sourceIds: ["part#1"], answer: task.answer, review: [] }]);
  expect(JSON.stringify(deck)).not.toContain("lesson.mp4");
  expect(() => makeDeck({ parts: null, facts: [] }, [task], new Map())).toThrow(/unknown tested/);
});

it("exports a separate student quiz and links explanations to the exact timed quote", () => {
  const deck = makeDeck(lesson, [task], takes);
  expect(deck.questions).toEqual([
    { id: "r1", type: "retrieval", question: `${setup} ${cue}` },
    { id: "q1", type: "transfer", question: task.question },
  ]);
  const student = JSON.stringify(deck.questions);
  for (const secret of [answer, task.answer, quote, "a-1", "Check the units."])
    expect(student).not.toContain(secret);
  expect(deck.answers).toMatchObject([
    { id: "r1", answer, review: [{ from: 17, to: 20, kind: "answer" }] },
    {
      id: "q1",
      task: "hidden",
      answer: task.answer,
      feedback: quote,
      sourceIds: ["part#1"],
      review: [{ from: 6, to: 7.8, kind: "quote", media: "lesson.mp4#t=6.000,7.800" }],
    },
  ]);
  const rows = deck.tsv.trim().split("\n");
  expect(rows).toHaveLength(2);
  expect(rows.every((row) => row.split("\t").length === 2)).toBe(true);
});
it("uses a whole chapter instead of guessing the instant of an ambiguous spoken quote", () => {
  const track = { script, words: [...take.words, ...take.words] };
  const deck = makeDeck(lesson, [task], new Map([["part", track]]));
  expect(deck.answers[1]?.review).toMatchObject([{ kind: "chapter", from: 6, to: 20 }]);
});

it.each(["\n\n", " "])(
  "links a recall cue to the stimulus without copying a named answer across %j",
  (gap) => {
    const prompt = "Which name did you just hear?";
    const name = "Polaris";
    const track = { ...take, script: `The star is “${name}.”${gap}${prompt} ${name}.` };
    const recall = {
      ...part,
      id: name,
      practice: { ...part.practice, cue: prompt, answer: `${name}.` },
    };
    const deck = makeDeck({ ...lesson, parts: [recall] }, [], new Map([[name, track]]));
    expect(deck.questions).toEqual([
      {
        id: "r1",
        type: "retrieval",
        question: prompt,
        stimulus: { part: 1, from: 6, to: 12, media: "lesson.mp4#t=6.000,12.000" },
      },
    ]);
    expect(deck.tsv.split("\t")[0]).toContain("lesson.mp4#t=6.000,12.000");
    expect(deck.tsv.split("\t")[0]).not.toContain(name);
  },
);
it.each([
  ["Escucha una palabra. Tren.", "¿Qué palabra acabo de decir?", "Tren, porque aún la recuerdas."],
  ["Oye estas dos palabras. Sol, luna.", "¿Cómo quedan al revés?", "Luna, sol."],
  ["Listen to the word. Train.", "Which word did you hear?", "Train, the word you heard."],
])(
  "keeps spoken practice off the front of the card even with an explanation for %s",
  (setup, cue, answer) => {
    const track = { ...take, script: `${quote}\n\n${setup} ${cue} ${answer}` };
    const recall = { ...part, practice: { ...part.practice, cue, answer } };
    const deck = makeDeck({ ...lesson, parts: [recall] }, [], new Map([["part", track]]));
    expect(deck.questions).toMatchObject([
      { question: cue, stimulus: { part: 1, from: 6, to: 12 } },
    ]);
    expect(deck.tsv.split("\t")[0]).toBe(`${cue} lesson.mp4#t=6.000,12.000`);
    expect(deck.answers).toMatchObject([{ answer }]);
  },
);

it("rejects a stimulus whose timing would play the answer", () => {
  const track = { ...take, script: `${setup}\n\n${cue} ${answer}` };
  const late = { ...part, practice: { ...part.practice, questionAt: part.practice.answerAt + 1 } };
  expect(() => makeDeck({ ...lesson, parts: [late] }, [], new Map([["part", track]]))).toThrow(
    /overlaps answer/,
  );
});

it("keeps the deck usable for supplied courses without inventing hidden tasks", () => {
  const deck = makeDeck({ ...lesson, facts: [{ id: "part#1", atom: null }] }, [], takes);
  expect(deck.questions.map((q) => q.type)).toEqual(["retrieval"]);
});
it("prevents formula cells and multiline fields in tab exports", () => {
  const deck = makeDeck(
    lesson,
    [{ ...task, question: " =SUM(1)\t ask \n something", answer: "@foo" }],
    takes,
  );
  const row = deck.tsv.trim().split("\n")[1];
  expect(row).toBe(`'=SUM(1) ask something\t'@foo ${quote}`);
});
it("refuses a failed task, a detached source and a stale transcript", () => {
  expect(() => makeDeck(lesson, [{ ...task, passed: false }], takes)).toThrow(/failed/);
  expect(() => makeDeck(lesson, [{ ...task, atoms: ["wrong"] }], takes)).toThrow(/unknown/);
  expect(() => makeDeck({ ...lesson, facts: [] }, [], takes)).toThrow(/source/);
  expect(() =>
    makeDeck(lesson, [task], new Map([["part", { ...take, script: script.toUpperCase() }]])),
  ).toThrow(/detached/);
});

it("keeps held-out transfer independent when a writer did not ask a question", () => {
  const plain = { ...lesson, parts: [{ ...part, practice: null }] };
  expect(makeDeck(plain, [task], takes).questions).toEqual([
    { id: "q1", type: "transfer", question: task.question },
  ]);
  expect(makeDeck(plain, [], takes)).toEqual({ questions: [], answers: [], tsv: "" });
});

it("carries the independent video into both solution links and listening stimuli", () => {
  const src = "clip-02.mp4";
  const track = { ...take, script: `${setup} ${answer} ${cue} ${answer}` };
  const deck = makeDeck({ ...lesson, parts: [{ ...part, src }] }, [], new Map([["part", track]]));
  expect(deck.questions[0]).toMatchObject({ stimulus: { media: "clip-02.mp4#t=6.000,12.000" } });
  expect(deck.answers[0]?.review[0]?.media).toBe("clip-02.mp4#t=17.000,20.000");
  expect(deck.tsv).not.toContain("lesson.mp4");
  const transfer = makeDeck({ ...lesson, parts: [{ ...part, src }] }, [task], takes);
  expect(transfer.answers[1]?.review[0]?.media).toBe("clip-02.mp4#t=6.000,7.800");
});
