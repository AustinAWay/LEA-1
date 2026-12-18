import { type ScriptFormat, topicBudget } from "../config.ts";
import { termOf, topicOf } from "../course/cells.ts";
import type { Cell, Course } from "../course/types.ts";
import { directInstructionGate } from "../gates/direct-instruction.ts";
import {
  directiveFor,
  futureScanHits,
  futureVariantHits,
  isSuggestion,
  parseDraft,
  runDeterministicGates,
  wordCap,
} from "../gates/index.ts";
import type { Draft, GateContext, GateResult } from "../gates/types.ts";
import { demonstrationGate } from "../judges/demonstration.ts";
import type { FutureScan } from "../judges/future-term.ts";
import { reviewInstruction } from "../judges/instruction-review.ts";
import { orderedJudges } from "../judges/ordered-judges.ts";
import { createPaidGates } from "../judges/paid-judges.ts";
import { inSpanish } from "../language.ts";
import type { Effort } from "../llm/writer.ts";
import type { ModelRunner } from "../model/types.ts";
import type { ModelFor } from "../models.ts";
import { allocationFor } from "../prompts/instruction-plan.ts";
import { writerTypeOf } from "../prompts/topic-type.ts";
import { wrapUntrusted } from "../prompts/untrusted.ts";
import { exampleDetails, pairedGuidance, planForWriter } from "../prompts/worked-example.ts";
import { writerPromptFor } from "../prompts/writer-prompt.ts";
import { failureDossier } from "../repair/dossier.ts";
import type { Tier1Verdict } from "../repair/editor.ts";
import { makeEdit, makeGenerate } from "../repair/port-builders.ts";
import { chooseTopicType } from "../repair/retype.ts";
import type { CellPorts, Take } from "../repair/types.ts";
import type { PromptPair } from "../run/types.ts";
import { judgeContextFor } from "./judge-context.ts";
import { spanishChecks } from "./spanish.ts";

const FUTURE_GATES = new Set(["upcomingTopics", "upcomingAlias"]);
export const SESSION_MAX_WORDS = 150;
const FOLLOW_UP_EXCLUDED = new Set([...FUTURE_GATES, "length"]);
const INTRO_VERSION = "v47";

interface CellPortsInput {
  format?: ScriptFormat;
  course: Course;
  cell: Cell;
  llm: ModelRunner;
  prompt: PromptPair;
  modelFor: ModelFor;
  writerEffort?: Effort | undefined;
  injectedDraft: string | null;
  signal: AbortSignal;
}

function futureScansFor(ctx: GateContext, gates: GateResult[]): FutureScan[] {
  const scans: FutureScan[] = [];
  for (const gate of gates) {
    if (gate.gate === "upcomingTopics") {
      scans.push({ gate, hits: gate.pass ? [] : futureScanHits(ctx), scope: "later-LESSON" });
    } else if (gate.gate === "upcomingAlias") {
      scans.push({ gate, hits: gate.pass ? [] : futureVariantHits(ctx), scope: "head-stripped" });
    }
  }
  return scans;
}

export function cellPortsFor(input: CellPortsInput): CellPorts {
  const { course, cell, llm, signal, format = "course" } = input;
  const plan = input.prompt.instructionPlan;
  const design = plan?.design;
  const allocation = allocationFor(cell.id, plan);
  const contextFor = (draft: Draft): GateContext => ({ course, cell, draft, allocation });
  const allGates = new WeakMap<Draft, GateResult[]>();
  const gatesOf = (draft: Draft): GateResult[] => {
    const cached = allGates.get(draft);
    if (cached) return cached;
    const computed = runDeterministicGates(contextFor(draft));
    if (input.prompt.directInstruction)
      computed.push(directInstructionGate(draft.script, plan?.modeling));
    if (plan?.design && cell.kind === "topic") computed.push(demonstrationGate(plan, draft.script));
    if (inSpanish())
      computed.push(...spanishChecks(contextFor(draft), input.prompt.directInstruction));
    allGates.set(draft, computed);
    return computed;
  };
  const drafts = new Map<string, Draft>();
  const parseOnce = (raw: string): Draft => {
    const cached = drafts.get(raw);
    if (cached) return cached;
    const draft = parseDraft(raw);
    drafts.set(raw, draft);
    return draft;
  };
  let current = contextFor(parseDraft(""));
  const cap = wordCap(current);
  const term = termOf(course, cell);
  const isBlocking = (result: GateResult) => !isSuggestion(result.gate, cell.kind);
  const lengthCheck = (raw: string): Tier1Verdict => {
    const draft = parseOnce(raw);
    const context = contextFor(draft);
    const directives = gatesOf(draft)
      .filter((gate) => !gate.pass && isBlocking(gate) && !FOLLOW_UP_EXCLUDED.has(gate.gate))
      .map((gate) => `- ${directiveFor(gate, context)}`);
    return {
      wordCount: draft.wordCount,
      ceiling: SESSION_MAX_WORDS,
      fixDirective: directives.length > 0 ? directives.join("\n") : null,
    };
  };
  const model = input.modelFor("scriptJudge");
  const makePaidGates = () => {
    const context = judgeContextFor(course, cell, { others: model }, format, allocation);
    const future = (draft: Draft) => futureScansFor(contextFor(draft), gatesOf(draft));
    if (!plan) return createPaidGates(llm, context, future);
    const checks = (draft: Draft) => gatesOf(draft).filter((g) => !FUTURE_GATES.has(g.gate));
    return orderedJudges({ llm, context, plan, future, checks });
  };
  let paidGates = makePaidGates();
  let generate = makeGenerate(llm, {
    format,
    prompt: input.prompt,
    label: cell.id,
    parseDraft: parseOnce,
    ...(input.writerEffort ? { effort: input.writerEffort } : {}),
  });
  const retype: CellPorts["retype"] =
    format === "course" && cell.kind === "topic"
      ? async (failing) => {
          const topic = topicOf(course, cell.id);
          const next = await chooseTopicType(llm, {
            model: input.modelFor("scriptWriter"),
            label: cell.id,
            term: topic.term,
            definition: topic.definition,
            statements: topic.atoms,
            current: writerTypeOf(topic),
            evidence: failing.flatMap((gate) => gate.evidence),
          });
          if (next === null) return null;
          topic.type = next;
          paidGates = makePaidGates();
          generate = makeGenerate(llm, {
            prompt: writerPromptFor(course, cell),
            label: `${cell.id} as ${next}`,
            parseDraft: parseOnce,
            ...(input.writerEffort ? { effort: input.writerEffort } : {}),
          });
          const take = await generate(failureDossier(failing, 1), input.modelFor("scriptWriter"));
          return { type: next, take };
        }
      : undefined;
  const initial: Take | undefined =
    input.injectedDraft === null
      ? undefined
      : { raw: input.injectedDraft, draft: parseOnce(input.injectedDraft), madeBy: "owner" };
  return {
    format,
    meta: {
      kind: cell.kind,
      lessonItemId: cell.id,
      term,
      model: input.modelFor("scriptWriter"),
      band: cell.kind === "topic" ? { ...topicBudget(course.shortClips) } : null,
      ...(cell.kind === "lesson" ? { introVersion: INTRO_VERSION } : {}),
    },
    cap,
    pairing: {
      writer: input.modelFor("scriptWriter"),
      checker: input.modelFor("scriptAccuracyJudge"),
    },
    ...(initial ? { initial } : {}),
    ...(design?.demonstration?.nonExample && {
      exampleOverride: [
        pairedGuidance,
        wrapUntrusted(
          "course",
          JSON.stringify({
            selection: { objective: design.selection.objective, rule: design.selection.rule },
            demonstration: exampleDetails(design.demonstration),
          }),
        ),
      ].join("\n"),
    }),
    generate: (dossier, writerModel) => generate(dossier, writerModel),
    edit: makeEdit(llm, {
      format,
      grounded: !!plan?.design,
      model: input.modelFor("surgicalEditor"),
      kind: cell.kind,
      cap,
      term,
      parseDraft: parseOnce,
      tier1Check: lengthCheck,
    }),
    deterministicGates(draft) {
      current = contextFor(draft);
      return gatesOf(draft).filter((gate) => !FUTURE_GATES.has(gate.gate));
    },
    ...(plan && {
      coverage: (draft: Draft) => reviewInstruction(llm, model, "coverage", plan, draft.script),
    }),
    paidGates: (draft, check) => paidGates(draft, check),
    ...(retype ? { retype } : {}),
    statements: cell.kind === "topic" ? topicOf(course, cell.id).atoms : [],
    isBlocking,
    directiveFor: (result) => {
      if (
        !plan ||
        !["coverage", "instruction", "relevance", "depth", "clarity", "demonstration"].includes(
          result.gate,
        )
      )
        return directiveFor(result, current);
      const evidence = wrapUntrusted(
        "lesson-text",
        JSON.stringify({ plan: planForWriter(plan), finding: result.detail }),
      );
      if (result.gate === "clarity" || result.gate === "demonstration")
        return `Rewrite the unclear step using only the assigned facts. Show the starting information, action and reason for the result. Give every pronoun a clear referent. Make the close stand alone. ${evidence}`;
      return directiveFor({ ...result, detail: evidence }, current);
    },
    checkBudget() {
      if (signal.aborted) throw new Error(`cellPortsFor: ${cell.id} aborted by the spend cap`);
    },
  };
}
