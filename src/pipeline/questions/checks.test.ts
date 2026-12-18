import { describe, expect, it } from "vitest";
import { withContentLanguage } from "../language.ts";
import { checkDraft } from "./checks.ts";
import { TOPIC } from "./fixtures/topic.ts";
import type { ChoiceDraft, QuestionDraft } from "./types.ts";

const plan = {
  id: "def:recall",
  type: "choice" as const,
  form: "recall" as const,
  atomIds: ["def"],
  sources: [],
  contrast: null,
  disputed: false,
};

const good: ChoiceDraft = {
  type: "choice",
  plan,
  stem: "What does the drive ratio measure on a bicycle?",
  explanation: "The ratio counts rear wheel turns for one turn of the pedals.",
  options: [
    { id: "A", text: "Wheel turns per pedal turn", whyWrong: null, sourceAtomId: null },
    {
      id: "B",
      text: "Pedal turns per minute",
      whyWrong: "That measures cadence.",
      sourceAtomId: "mis",
    },
    {
      id: "C",
      text: "Distance per wheel turn",
      whyWrong: "That describes tire circumference.",
      sourceAtomId: "enc",
    },
  ],
  key: "A",
};

const withOptions = (options: ChoiceDraft["options"], key = "A"): ChoiceDraft => ({
  ...good,
  options,
  key,
});
const problem = (draft: QuestionDraft) => checkDraft(draft, TOPIC).problem;

describe("checkDraft", () => {
  it("checks Spanish distractors, explanations and punctuation only for a Spanish lesson", () => {
    const draft: ChoiceDraft = {
      ...good,
      stem: "¿Qué mide la relación de transmisión de una bicicleta?",
      explanation: "Cuenta las vueltas de la rueda trasera por cada vuelta de los pedales.",
      options: [
        { id: "A", text: "Vueltas de rueda por pedalada", whyWrong: null, sourceAtomId: null },
        {
          id: "B",
          text: "Vueltas de pedal por minuto",
          whyWrong: "Eso mide la cadencia del ciclista.",
          sourceAtomId: "mis",
        },
      ],
    };
    withContentLanguage("es", () => {
      expect(problem(draft)).toBeNull();
      expect(problem({ ...draft, stem: draft.stem.slice(1) })).toMatch(/signos/);
      expect(problem({ ...draft, explanation: "The wheel turns when the rider pedals." })).toMatch(
        /español/,
      );
      expect(
        problem({
          ...draft,
          options: [
            ...draft.options,
            {
              id: "C",
              text: "Todas las anteriores",
              whyWrong: "Solo una es correcta.",
              sourceAtomId: "mis",
            },
          ],
        }),
      ).toMatch(/all of the above/);
    });
    expect(problem(good)).toBeNull();
  });
  it("passes a well-formed choice question", () => {
    expect(problem(good)).toBeNull();
  });

  it("refuses an all-of-the-above option, a duplicate option and a missing reason", () => {
    expect(
      problem(
        withOptions([
          ...good.options.slice(0, 2),
          { id: "C", text: "All of the above", whyWrong: "x", sourceAtomId: null },
        ]),
      ),
    ).toMatch(/all of the above/);
    expect(
      problem(
        withOptions([
          ...good.options.slice(0, 2),
          { id: "C", text: "pedal turns per minute", whyWrong: "x", sourceAtomId: null },
        ]),
      ),
    ).toMatch(/say the same/);
    expect(
      problem(
        withOptions([
          good.options[0] as ChoiceDraft["options"][number],
          { id: "B", text: "Distance per wheel turn", whyWrong: null, sourceAtomId: null },
        ]),
      ),
    ).toMatch(/no reason/);
  });

  it("rejects a leaked choice, an oversized answer and a key without an option", () => {
    expect(
      problem({ ...good, stem: "Which phrase refers to wheel turns per pedal turn?" }),
    ).toMatch(/sits in the stem/);
    expect(
      problem(
        withOptions([
          {
            id: "A",
            text: "The number of turns that the rear wheel completes while the pedals travel around the crank an entire time",
            whyWrong: null,
            sourceAtomId: null,
          },
          ...good.options.slice(1),
        ]),
      ),
    ).toMatch(/longer than the others/);
    expect(problem(withOptions(good.options, "Z"))).toMatch(/exactly one key/);
    expect(problem(withOptions(good.options.slice(0, 1)))).toMatch(/2 to 4/);
  });

  it("refuses a web address and an invisible character, and names an ambiguous one", () => {
    expect(problem({ ...good, explanation: "See https://example.com/a for more." })).toMatch(
      /web address/,
    );
    expect(problem({ ...good, stem: `What makes​ a gear turn?` })).toMatch(/invisible/);
    const spaced = checkDraft({ ...good, explanation: "See example dot com for more." }, TOPIC);
    expect(spaced.problem === null || /web address/.test(spaced.problem)).toBe(true);
  });

  it("checks written and number questions", () => {
    const written: QuestionDraft = {
      type: "written",
      plan: { ...plan, type: "written", form: null, atomIds: ["def"] },
      stem: "Explain a bicycle drive ratio.",
      explanation: "Name the two counts and say which one divides the other.",
      rubric: [{ atomId: "def", statement: "x" }],
      modelAnswer: "The ratio gives rear wheel rotations per pedal revolution.",
    };
    expect(problem(written)).toBeNull();
    expect(problem({ ...written, rubric: [] })).toMatch(/rubric/);
    expect(problem({ ...written, modelAnswer: "Explain a bicycle drive ratio" })).toMatch(
      /repeats/,
    );
    expect(problem({ ...written, plan: { ...written.plan, atomIds: ["nope"] } })).toMatch(
      /does not exist/,
    );
    expect(problem({ ...written, explanation: " " })).toMatch(/empty/);
    const number: QuestionDraft = {
      type: "number",
      plan: { ...plan, type: "number", form: null },
      stem: "r?",
      explanation: "d over p",
      numberKey: { formula: "d / p", unit: "", tolerance: 0, variants: [], template: "r?" },
    };
    expect(problem(number)).toMatch(/variant/);
  });
});
