import { askAgent } from "../atoms/ask.ts";
import { type Checker, checkerCompany, type Metered } from "../atoms/deps.ts";
import { PromptBlock, prompt } from "../atoms/prompt.ts";
import { gradeFreeResponse } from "../practice/grade.ts";
import { atomsBlock, type Labels } from "./labels.ts";
import {
  choiceReview,
  choiceReviewTool,
  type SolverRecord,
  solverRecord,
  solverTool,
} from "./records.ts";
import type { ChoiceDraft, QuestionDraft, QuestionTopic } from "./types.ts";

const SOLVER_MAX_TOKENS = 3000;
const MAX_OBJECTION_LENGTH = 500;

export interface SolveResult {
  readonly problem: string | null;
  readonly checkedBy: Checker;
  readonly giveaway: boolean;
}

const optionLines = (draft: ChoiceDraft) =>
  PromptBlock.join(
    draft.options.map(
      (option) => prompt`${PromptBlock.word(option.id.toLowerCase())}. ${option.text}`,
    ),
    "\n",
  );

function questionBlock(draft: QuestionDraft, review: boolean) {
  if (draft.type === "choice") {
    const question = prompt`${draft.stem}
Options:
${optionLines(draft)}
This is a choice question.`;
    if (!review) return question;
    return prompt`${question}
Before accepting one answer, try to construct a case allowed by the exact wording where another option would also work or describe the very same response. Test missing conditions, ties and cases where the operation leaves the input unchanged. Do not assume an unstated condition. Put the smallest such case and affected options in counterexample, even if one option is clearly intended. Otherwise set counterexample to null. Check each other option exactly once.`;
  }
  if (draft.type === "number") {
    return prompt`${draft.stem}
This is a number question.${draft.numberKey.unit === "" ? "" : ` The unit is ${draft.numberKey.unit}.`}`;
  }
  if (draft.type === "code") {
    return prompt`${draft.stem}
This is a code task.`;
  }
  return prompt`${draft.stem}
This is a written question.`;
}

function addressesBlock(addresses: readonly string[]) {
  return addresses.length === 0
    ? prompt`None.`
    : PromptBlock.join(
        addresses.map((address) => prompt`${address}`),
        "\n",
      );
}

function onlyTagged(topic: QuestionTopic, draft: QuestionDraft): ReadonlySet<string> {
  const known = new Set(topic.atoms.map((atom) => atom.id));
  return new Set(draft.plan.atomIds.filter((id) => known.has(id)));
}

async function ask(
  draft: QuestionDraft,
  topic: QuestionTopic,
  labels: Labels,
  possibleAddresses: readonly string[],
  withAtoms: boolean,
  meter: Metered,
  checkChoiceOverlap = false,
) {
  const review = checkChoiceOverlap && withAtoms && draft.type === "choice";
  return askAgent<SolverRecord>(meter, {
    agent: "questionSolver",
    promptFolder: "questions",
    prompt: "question-solver-v1.md",
    values: {
      atoms: withAtoms
        ? atomsBlock(topic, labels, onlyTagged(topic, draft))
        : prompt`No atoms are given. Answer from the wording alone and say honestly what you relied on.`,
      question: questionBlock(draft, review),
      addresses: addressesBlock(possibleAddresses),
    },
    tool: review ? choiceReviewTool : solverTool,
    record: review ? choiceReview : solverRecord,
    label: `question solver (${withAtoms ? "atoms" : "no atoms"}, ${draft.plan.id})`,
    maxTokens: SOLVER_MAX_TOKENS,
  });
}

function choiceProblem(draft: ChoiceDraft, record: SolverRecord): string | null {
  if (record.counterexample) {
    return `multiple options can apply. Revise the stem or choices to rule out this case: ${record.counterexample.slice(0, MAX_OBJECTION_LENGTH)}`;
  }
  if (record.option.toUpperCase() !== draft.key) {
    return `the solver chose ${record.option || "no option"}, not the key ${draft.key}`;
  }
  if (record.counterexample === null && record.optionChecks.length !== draft.options.length - 1)
    return "the solver must check every alternative exactly once";
  const open = draft.options
    .filter((option) => option.id !== draft.key)
    .filter((option) => {
      const check = record.optionChecks.find((item) => item.option.toUpperCase() === option.id);
      return check === undefined || !check.falseFromAtoms;
    });
  return open.length === 0
    ? null
    : `the atoms do not make option ${open.map((option) => option.id).join(", ")} false, so it may also be right`;
}

function numberProblem(draft: QuestionDraft, record: SolverRecord): string | null {
  if (draft.type !== "number") return null;
  const first = draft.numberKey.variants[0];
  if (record.number === null || first === undefined) return "the solver gave no number";
  return Math.abs(record.number - first.key) <= draft.numberKey.tolerance
    ? null
    : `the solver reached ${record.number}, not ${first.key}`;
}

async function writtenProblem(
  draft: QuestionDraft,
  record: SolverRecord,
  meter: Metered,
): Promise<string | null> {
  if (draft.type !== "written") return null;
  const graded = await gradeFreeResponse(
    {
      question: draft.stem,
      rubric: draft.rubric.map((line) => ({ id: line.atomId, statement: line.statement })),
      answer: record.answer,
      modelAnswer: draft.modelAnswer,
    },
    meter,
  );
  if (graded.status === "deferred")
    return "the rubric could not be checked against the solver's answer";
  const missing = graded.marks.filter((mark) => mark.mark !== "present");
  return missing.length === 0
    ? null
    : `the answer the solver wrote from the atoms does not satisfy the rubric (${missing.length} of ${graded.marks.length} atoms)`;
}

function disagreement(draft: QuestionDraft, record: SolverRecord): string | null {
  if (record.outsideInstruction) return "it tells the learner to do something outside learning";
  if (draft.type === "choice") return choiceProblem(draft, record);
  return numberProblem(draft, record);
}

function objection(problem: string, record: SolverRecord, includeFeedback: boolean) {
  if (!includeFeedback || record.outsideInstruction) return problem;
  const note = record.note.trim().slice(0, MAX_OBJECTION_LENGTH);
  return note ? `${problem}. Solver feedback: ${note}` : problem;
}

export async function solveBlind(
  draft: QuestionDraft,
  topic: QuestionTopic,
  labels: Labels,
  possibleAddresses: readonly string[],
  meter: Metered,
  includeFeedback: boolean,
  checkChoiceOverlap = false,
): Promise<SolveResult> {
  const solved = await ask(
    draft,
    topic,
    labels,
    possibleAddresses,
    true,
    meter,
    checkChoiceOverlap,
  );
  const checkedBy = checkerCompany(meter, "questionSolver", solved.model);
  const first =
    disagreement(draft, solved.value) ?? (await writtenProblem(draft, solved.value, meter));
  if (first !== null)
    return { problem: objection(first, solved.value, includeFeedback), checkedBy, giveaway: false };
  if (draft.type !== "choice") return { problem: null, checkedBy, giveaway: false };
  const bare = await ask(draft, topic, labels, possibleAddresses, false, meter);
  if (checkChoiceOverlap && bare.value.outsideInstruction)
    return {
      problem: "it tells the learner to do something outside learning",
      checkedBy,
      giveaway: false,
    };
  const bareGiveaway =
    bare.value.option.toUpperCase() === draft.key && bare.value.basis === "wording";
  const giveaway = bareGiveaway || solved.value.basis === "wording";
  return {
    problem: giveaway
      ? objection(
          bareGiveaway
            ? "it gives itself away: a solver with no atoms got it from the wording"
            : "it gives itself away: the solver used the wording instead of the supplied atoms",
          bareGiveaway ? bare.value : solved.value,
          includeFeedback,
        )
      : null,
    checkedBy,
    giveaway,
  };
}
