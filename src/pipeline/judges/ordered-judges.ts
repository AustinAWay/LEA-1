import { isSuggestion } from "../gates/advisory.ts";
import type { Draft, GateResult } from "../gates/types.ts";
import type { ModelRunner } from "../model/types.ts";
import type { InstructionPlan } from "../prompts/instruction-plan.ts";
import { exampleDetails } from "../prompts/worked-example.ts";
import { runAccuracyJudge } from "./accuracy.ts";
import { reviewClarity } from "./clarity.ts";
import type { JudgeContext } from "./context.ts";
import { runElementsJudge } from "./elements.ts";
import { runExampleFitJudge } from "./example-fit.ts";
import { type FutureScan, judgeFutureScan } from "./future-term.ts";
import { reviewInstruction } from "./instruction-review.ts";
import type { PaidGates } from "./paid-judges.ts";
import { runWorkingMemoryJudge } from "./working-memory.ts";

interface ReviewInput {
  llm: ModelRunner;
  context: JudgeContext;
  plan: InstructionPlan;
  checks(draft: Draft): GateResult[];
  future(draft: Draft): FutureScan[];
}

function sequence(input: ReviewInput, draft: Draft) {
  const { llm, context, plan } = input;
  const { cell, concept, sourceContent, format } = context;
  const { script, examples, wordCount } = draft;
  const model = context.models.others;
  const checks = input.checks(draft);
  const reading = new Set([
    "readingLevel",
    "length",
    "marker",
    "spokenForm",
    "unspokenSymbols",
    "spanishLanguage",
    "spanishReadability",
  ]);
  const stages: (() => Promise<GateResult>)[] = [
    ...checks.filter((g) => reading.has(g.gate)).map((g) => async () => g),
    () =>
      runWorkingMemoryJudge(
        llm,
        {
          script,
          wordCount,
          concept,
          cell,
          model,
          ...(plan.screenedPrior && { taught: plan.prior }),
        },
        format,
      ),
    ...checks.filter((g) => !reading.has(g.gate)).map((g) => async () => g),
    ...input.future(draft).map((scan) => () => judgeFutureScan(llm, scan, script, model, format)),
    () => runExampleFitJudge(llm, { script, examples, sourceContent, model }, format),
    () =>
      runElementsJudge(
        llm,
        { script, term: concept.term, declaredCases: examples, cell, model },
        format,
      ),
    ...(plan.design
      ? [() => reviewClarity(llm, { model, kind: cell.kind, script, modeling: plan.modeling })]
      : []),
    () => reviewInstruction(llm, model, "instruction", plan, script),
    () => reviewInstruction(llm, model, "relevance", plan, script),
    () => reviewInstruction(llm, model, "depth", plan, script),
  ];
  return stages;
}

function exampleFailure(gate: GateResult, context: JudgeContext): GateResult {
  const fix =
    context.cell.kind === "lesson"
      ? "Remove the example and compare the lesson's ideas directly."
      : "Use only the assigned case or a demonstration drawn from the supplied facts. Explain how each step illustrates the idea.";
  return { ...gate, gate: "clarity", detail: [fix, gate.detail, ...gate.evidence].join(" ") };
}

function workedExample(plan: InstructionPlan) {
  const example = plan.design?.demonstration;
  if (example) return JSON.stringify(exampleDetails(example));
  return plan.example ? JSON.stringify(plan.example) : null;
}

export function orderedJudges(input: ReviewInput): PaidGates {
  return async (draft, check) => {
    const { llm, context, plan } = input;
    const { sourceContent, format } = context;
    const fact = await runAccuracyJudge(
      llm,
      {
        script: draft.script,
        sourceContent,
        workedExample: workedExample(plan),
        model: check.checkerModel,
        writer: check.writer,
      },
      format,
    );
    const result = { gates: [fact.gate], checkedBy: fact.checkedBy };
    if (!fact.gate.pass) return result;
    for (const stage of sequence(input, draft)) {
      const gate = await stage();
      result.gates.push(gate);
      if (!gate.pass && plan.design && gate.gate === "exampleFit") {
        result.gates.push(exampleFailure(gate, context));
        break;
      }
      if (!gate.pass && !isSuggestion(gate.gate, context.cell.kind)) break;
    }
    return result;
  };
}
