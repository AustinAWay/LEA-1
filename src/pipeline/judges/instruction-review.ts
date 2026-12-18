import { z } from "zod";
import { paragraphsOf } from "../gates/text.ts";
import type { GateResult } from "../gates/types.ts";
import { readReply } from "../llm/reply.ts";
import type { ModelRunner } from "../model/types.ts";
import type { InstructionPlan } from "../prompts/instruction-plan.ts";
import { promptText, wrapUntrusted } from "../prompts/untrusted.ts";
import { exampleDetails } from "../prompts/worked-example.ts";
import {
  applicationPrompt,
  applications as applicationSchema,
  checkApplications,
} from "./application.ts";

const criteria = {
  coverage:
    "Check each required statement against the script. Does it address every part of the objective, including conditions and exceptions? A keyword, heading or promise to cover it is insufficient. Use the supplied CED section when available. Never invent an external requirement.",
  instruction:
    "Check whether a novice is actually taught each objective. A mention or bare answer is insufficient. Look for direct instruction in plain words. For modeling, require a worked example that explains the reasoning behind each move. For comparison, require the relevant similarity or difference and how to tell the cases apart. Apply the teaching moves specified in the plan.",
  relevance:
    "Read every sentence. Check whether it advances a planned objective or a necessary prerequisite. Flag unnecessary content, tangents, unrelated examples and redundant explanations against the nearest objective. Quote the distracting passage and specify what to cut or refocus. Keep useful scaffolding.",
  depth:
    "Check whether the learner can apply each objective at the intended depth. Test the explanation of how or why, the link from example to principle and any required boundary cases. Flag shallow recall where reasoning is required and excessive detail beyond the stated scope. Name the exact reasoning step to add or simplify.",
};

type Stage = keyof typeof criteria;

const assessment = z.strictObject({
  pass: z.boolean(),
  evidence: z.string().min(1).nullable(),
  reason: z.string().trim().min(1).max(800),
});
const reply = z.strictObject({
  checks: z.array(assessment.extend({ id: z.string().min(1) })),
});
const applied = reply.extend({ demonstration: assessment, distinction: assessment });
const paired = applied.extend({ rule: assessment, nonExample: assessment });

function reviewTargets(plan: InstructionPlan) {
  const { design } = plan;
  if (!design) return plan;
  return {
    term: plan.term,
    curriculumExcerpt: plan.curriculumExcerpt,
    objectives: plan.objectives,
    ...(plan.reasoning && { reasoning: plan.reasoning }),
    ...(plan.applicationIds && { applicationIds: plan.applicationIds }),
    example: plan.example,
    ...(design.demonstration && { demonstration: exampleDetails(design.demonstration) }),
    steps: plan.steps.map(({ paragraph, move, misconception }) => ({
      paragraph,
      move,
      misconception,
    })),
    design: {
      learnerCan: design.learnerCan,
      bigIdea: design.bigIdea,
      ...(design.selection.rule && {
        objective: design.selection.objective,
        rule: design.selection.rule,
      }),
      steps: design.steps.map(({ paragraph, sourceIds, purpose }) => ({
        paragraph,
        sourceIds,
        purpose,
      })),
    },
  };
}

type Demonstration = NonNullable<InstructionPlan["design"]>["demonstration"];

const fullEvidence = (worked: Demonstration, applications: readonly string[]) => [
  "First state in your reason what the quoted words explicitly teach. Check it against both the objective and the learner’s goal. Never infer an unstated claim, condition or reasoning step from the plan, example notes or your knowledge. Treat a misconception as an error requiring correction.",
  "Check every assigned move in design.steps. For an assigned example, verify that the script uses that case and shows why the result follows. Fail if it substitutes another case or assumes the listener knows the setup.",
  ...(worked
    ? [
        "Verify the demonstration in paragraph 2 against the selected case, not just the definition. Reconstruct the setup, task, action and result. Fail any missing link or unexplained change. Givens illustrate the rule and are never evidence for factual claims.",
        "Check paragraph 3 on its own. Name the deciding feature that lets a learner handle an unfamiliar case. Fail a bare repetition, an unnamed alternative when two terms are contrasted, or a reference to an earlier part that cannot stand alone.",
        `Return only {"checks":[{"id":"objective ID","pass":true,"evidence":"entire paragraph verbatim","reason":"specific rationale"}],"demonstration":{"pass":true,"evidence":"entire paragraph 2 verbatim","reason":"worked reasoning"},"distinction":{"pass":true,"evidence":"entire paragraph 3 verbatim","reason":"deciding feature"}${worked.nonExample ? ',"rule":{"pass":true,"evidence":"entire paragraph 1 verbatim","reason":"condition and decision"},"nonExample":{"pass":true,"evidence":"entire paragraph 3 verbatim","reason":"change, different outcome and explanation"}' : ""}}. Mark any defect false.`,
      ]
    : applications.length
      ? [applicationPrompt]
      : [
          'Return only JSON matching {"checks":[{"id":"objective ID","pass":true,"evidence":"entire paragraph verbatim","reason":"specific rationale"}]}.',
        ]),
  ...(worked?.nonExample
    ? [
        "Assess rule and nonExample independently of objective coverage.",
        "For rule, reconstruct from paragraph 1 the observable decision in design.objective, its deciding condition and what follows. Fail an unstated rule, a vague learning goal or a different subject. For demonstration verify that paragraph 2 actually uses that condition to justify the positive decision.",
        "For nonExample, identify what changed from paragraph 2, the different decision and why the same rule produces it. All three must be audible in paragraph 3 and agree with the approved variation. Fail a repeated definition, generic limit, second positive, unrelated situation or a conclusion the facts do not warrant. A reader inventing a possible contrast cannot supply missing narration.",
      ]
    : []),
  "Give one check per objective. Copy each ID exactly. For a pass, quote the full paragraph that teaches it, counting blank-line-separated paragraphs from 1. Its sourceIds must include the objective ID. Where several apply, cite the strongest one and check every use.",
  "For a failure quote the full defective paragraph, or use null for absent material. Identify the paragraph and explain what to change. Keep each reason under 800 characters.",
];

function teachingChecks(result: unknown, script: string, worked: NonNullable<Demonstration>) {
  const pair = worked.nonExample ? paired.parse(result) : null;
  const review = pair ?? applied.parse(result);
  const paragraphs = paragraphsOf(script);
  function move(id: string, paragraph: number, check: z.infer<typeof assessment>) {
    if (check.evidence === null ? check.pass : check.evidence !== paragraphs[paragraph - 1])
      throw new Error(`Expected paragraph ${paragraph} for ${id}`);
    return { id, ...check };
  }
  const moves = [
    move("demonstration", 2, review.demonstration),
    move("distinction", 3, review.distinction),
  ];
  if (pair) {
    moves.unshift(move("rule", 1, pair.rule));
    const other = move("nonExample", 3, pair.nonExample);
    if (other.pass && paragraphs.slice(0, 2).includes(paragraphs[2] ?? "")) {
      other.pass = false;
      other.reason =
        "Replace the repeated paragraph with the changed condition, different result and reason.";
    }
    moves.push(other);
  }
  return { checks: review.checks, moves };
}

function checkParagraphs(
  checks: z.infer<typeof reply>["checks"],
  script: string,
  design: NonNullable<InstructionPlan["design"]>,
) {
  const paragraphs = paragraphsOf(script);
  for (const { id, evidence, pass } of checks) {
    if (evidence === null) continue;
    const valid = pass
      ? design.steps.some(
          (step) => step.sourceIds.includes(id) && paragraphs[step.paragraph - 1] === evidence,
        )
      : paragraphs.includes(evidence);
    if (!valid) throw new Error(`Expected a full script paragraph for ${id} at its assigned step`);
  }
}

function readChecks(
  result: unknown,
  script: string,
  worked: Demonstration,
  applications: readonly string[],
) {
  if (worked) return teachingChecks(result, script, worked);
  if (!applications.length) return { ...reply.parse(result), moves: [] };
  const extended = reply.extend({ applications: applicationSchema }).parse(result);
  return {
    checks: extended.checks,
    moves: checkApplications(extended.applications, applications, script),
  };
}

function verdict(
  text: string,
  stage: Stage,
  ids: readonly string[],
  script: string,
  design: InstructionPlan["design"],
  applications: readonly string[],
): GateResult {
  const result: unknown = JSON.parse(text);
  const { checks, moves } = readChecks(
    result,
    script,
    stage === "instruction" ? design?.demonstration : undefined,
    applications,
  );
  const missing = new Set(ids);
  for (const check of checks) {
    const { id, evidence, pass } = check;
    if (!missing.delete(id)) throw new Error(`Unknown or duplicate objective ${id}`);
    if (evidence === null ? pass : !evidence.trim() || !script.includes(evidence))
      throw new Error(`Expected an exact script quote for ${id}`);
  }
  if (missing.size) throw new Error(`Missing objectives ${[...missing].join(", ")}`);
  if (design) checkParagraphs(checks, script, design);
  const assessed = [...checks, ...moves];
  const failures = assessed.filter((check) => !check.pass);
  return {
    gate: stage,
    pass: failures.length === 0,
    detail: failures.length
      ? failures.map((c) => `${c.id}: ${c.reason}`).join("\n")
      : `All ${ids.length} objectives passed ${stage} review`,
    evidence: assessed.map(
      (c) =>
        `${c.id} [${c.pass ? "pass" : "fail"}] ${c.evidence === null ? "Missing" : JSON.stringify(c.evidence)} — ${c.reason}`,
    ),
  };
}

export async function reviewInstruction(
  llm: ModelRunner,
  model: string,
  stage: Stage,
  plan: InstructionPlan,
  script: string,
): Promise<GateResult> {
  const ids = plan.objectives.map((objective) => objective.id);
  const applications = stage === "depth" && plan.design ? (plan.applicationIds ?? []) : [];
  const worked = stage === "instruction" ? plan.design?.demonstration : undefined;
  if (!ids.length || ids.some((id) => !id.trim()) || new Set(ids).size !== ids.length)
    throw new Error("Instruction review requires distinct, nonempty objective IDs");
  return readReply(
    llm,
    {
      agent: "scriptJudge",
      model,
      label: `instruction review (${stage})`,
      system: [
        `Review only ${stage} for the supplied lesson. ${criteria[stage]}`,
        ...(plan.reasoning && stage === "depth"
          ? [
              "Use reasoning only to identify the intended skill. For each step, locate the connection to the prior skill or an everyday starting point. When the goal asks why, check whether the listener can explain what would break without the key detail or action, and why. Fail the relevant objective if the script merely names the concept or assumes that link. Do not require an unrelated part of the course in this script.",
            ]
          : []),
        "Judge what the script teaches. The plan describes intent and cannot serve as evidence.",
        ...(plan.design
          ? fullEvidence(worked, applications)
          : [
              'Return only JSON matching {"checks":[{"id":"objective ID","pass":true,"evidence":"verbatim script excerpt","reason":"specific rationale"}]}.',
              "Give exactly one check per objective. Copy each ID exactly. Cite a short contiguous script excerpt for every pass and every identifiable defect. Use null only for missing material on a failed check. For each failure explain what to change and where. Keep each reason under 800 characters.",
            ]),
      ].join("\n"),
      user: promptText`PLAN
${wrapUntrusted("course", JSON.stringify(reviewTargets(plan)))}

SCRIPT
${wrapUntrusted("lesson-text", script)}`,
      maxTokens: Math.min(
        16000,
        512 + 400 * (ids.length + applications.length + (worked?.nonExample ? 4 : worked ? 2 : 0)),
      ),
      cacheSystem: true,
    },
    (text) => verdict(text, stage, ids, script, plan.design, applications),
  );
}
