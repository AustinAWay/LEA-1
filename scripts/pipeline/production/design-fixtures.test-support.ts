import { z } from "zod";
import { paragraphsOf } from "../../../src/pipeline/gates/text.ts";
import { fencedAfter } from "../../../src/pipeline/model/stand-ins/content-model/prompt-read.ts";

const source = z.object({ id: z.string() });
const input = z.object({
  primary: z.string(),
  paired: z.boolean().optional(),
  example: z.string().nullable(),
  facts: z.array(source),
  assigned: z.array(z.object({ paragraph: z.number(), required: z.array(z.string()) })),
});
const planSchema = z.object({
  objectives: z.array(source),
  design: z.object({
    steps: z.array(z.object({ paragraph: z.number(), sourceIds: z.array(z.string()) })),
  }),
});

type Request = { label: string; user: string; system: string };

function planFixture({ label, user }: Request) {
  const { primary, example, facts, assigned, paired } = input.parse(
    JSON.parse(fencedAfter(user, "INPUT")),
  );
  const support = facts.map((f) => f.id).filter((id) => id !== primary && id !== example);
  if (label === "select teaching facts")
    return {
      primary,
      example,
      support,
      objective: paired ? "Decide which stretches add to the total." : "Explain the rule",
      ...(paired && { rule: "Only a stretch traveled adds to the total." }),
      meaning: "The given definition",
      rationale: "Show the operation",
    };
  const needed = new Set(assigned.flatMap((step) => step.required));
  const extra = support.filter((id) => !needed.has(id));
  return {
    steps: assigned.map(({ paragraph, required }) => ({
      paragraph,
      purpose: "Teach the assigned statement",
      explain: "Show the deciding feature",
      sourceIds: [
        ...new Set([
          ...(required.length ? required : [primary]),
          ...(paragraph === 2 ? extra : []),
        ]),
      ],
    })),
  };
}

function reviewFixture(user: string) {
  const plan = planSchema.parse(JSON.parse(fencedAfter(user, "PLAN")));
  const text = fencedAfter(user, "SCRIPT");
  const paragraphs = paragraphsOf(text);
  const pass = text !== "Wrong.";
  return {
    checks: plan.objectives.map(({ id }) => {
      const step = plan.design.steps.find((s) => s.sourceIds.includes(id));
      if (!step) throw new Error("Missing assigned step");
      return {
        id,
        pass,
        evidence: pass ? paragraphs[step.paragraph - 1] : null,
        reason: pass ? "Fixture covers this objective." : "Restore the path length definition.",
      };
    }),
  };
}

function caseFixture({ label, user }: Request) {
  const pass = { pass: true, reason: "The result follows from the givens." };
  const data = JSON.parse(fencedAfter(user, "INPUT"));
  const { rule } = z.object({ rule: z.string().optional() }).parse(data);
  if (label === "review worked example")
    return {
      support: pass,
      reasoning: pass,
      clarity: pass,
      distinction: pass,
      ...(rule && { decision: pass, nonExample: pass }),
    };
  const { primary, example, facts } = input
    .pick({ primary: true, example: true })
    .extend({ facts: z.array(source.extend({ statement: z.string() })) })
    .parse(data);
  return {
    kind: example ? "assigned" : "illustration",
    sourceIds: [...new Set(example ? [primary, example] : [primary])],
    label: facts.find((f) => f.id === example)?.statement ?? "A single application",
    setup: "Start with the given information.",
    task: "Find the total.",
    action: "Count the relevant parts.",
    result: "The total includes every part.",
    why: "Each part contributes.",
    distinction: "The total is larger than a single part.",
    ...(rule && {
      nonExample: {
        change: "Stop before traveling the second stretch.",
        result: "Only the first stretch counts.",
        why: "An untraveled stretch adds nothing.",
      },
    }),
  };
}

export function designFixture(request: Request) {
  const { label, user, system } = request;
  if (["choose worked example", "review worked example"].includes(label))
    return caseFixture(request);
  if (["select teaching facts", "plan teaching moves"].includes(label)) return planFixture(request);
  if (label === "instruction review (instruction)" && system.includes("Verify the demonstration")) {
    const paragraphs = paragraphsOf(fencedAfter(user, "SCRIPT"));
    const check = (i: number) => ({
      pass: true,
      evidence: paragraphs[i],
      reason: "Fully explained.",
    });
    return {
      ...reviewFixture(user),
      demonstration: check(1),
      distinction: check(2),
      ...(system.includes('"nonExample"') && { rule: check(0), nonExample: check(2) }),
    };
  }
  if (label.startsWith("instruction review")) return reviewFixture(user);
  if (label !== "clarity review") return null;
  const paragraphs = paragraphsOf(fencedAfter(user, "SCRIPT"));
  return {
    ...(system.includes('"transfer":') && {
      transfer: {
        change: "Add a second trip on the same path.",
        prediction: "The total doubles because both trips count.",
        basis: paragraphs[2],
      },
    }),
    example: system.startsWith("Listen once as a novice to this intro.") ? null : paragraphs[1],
    checks: paragraphs.map((evidence, i) => ({
      paragraph: i + 1,
      pass: true,
      evidence,
      reason: "The reasoning follows from the previous step.",
    })),
  };
}
