import { expect, it } from "vitest";
import { topicOf } from "../course/cells.ts";
import { reviewInstruction } from "../judges/instruction-review.ts";
import { fakeLlm, queuedLlm } from "../llm/fake-llm.ts";
import { InvalidModelReply } from "../llm/reply.ts";
import { fixtureCourse } from "../run/fixture-course.ts";
import { applyDesign, designBrief, designScript } from "./script-design.ts";

const cell = { kind: "topic", id: "T-1.A::alpha" } as const;
const rule = "An even number splits into pairs with nothing left over.";
const positive = "Six socks make three pairs. Six is even because every sock has a partner.";
const negative =
  "An even number leaves no sock alone. Five socks leave one unpaired, so five fails the test.";
const pass = { pass: true, reason: "All items form pairs." };

async function paired() {
  const course = fixtureCourse();
  course.shortClips = true;
  const topic = topicOf(course, cell.id);
  topic.term = "Even number";
  topic.definition = rule;
  topic.atoms = [rule];
  topic.closing = { mode: "bound", scopeLimit: rule };
  topic.example = null;
  const brief = designBrief(course, cell, { mode: "paired" });
  const { primary, example } = brief;
  const selection = {
    primary,
    example,
    support: [],
    rule,
    meaning: rule,
    objective: "Decide whether a count is even by looking for an unpaired item.",
    rationale: "One unmatched sock is visible.",
  };
  const proposal = {
    kind: "illustration",
    label: "Socks",
    sourceIds: [primary],
    setup: "Six socks",
    task: "Check if the number is even.",
    action: "Form three pairs.",
    result: "Six is even.",
    why: "No sock remains.",
    distinction: "Check for an unmatched sock.",
    nonExample: { change: "Remove one sock.", result: "Five fails the test.", why: "One is left." },
  };
  const review = {
    support: pass,
    reasoning: pass,
    clarity: pass,
    distinction: pass,
    decision: pass,
    nonExample: pass,
  };
  const steps = [rule, positive, negative].map((explain, i) => ({
    paragraph: i + 1,
    purpose: selection.objective,
    explain,
    sourceIds: [primary],
  }));
  const runner = queuedLlm([selection, proposal, review, { steps }].map((v) => JSON.stringify(v)));
  const design = await designScript(runner.llm, "writer", brief, [], "judge");
  const plan = applyDesign(course, cell, design);
  const verdict = {
    checks: [{ id: primary, ...pass, evidence: rule }],
    rule: { ...pass, evidence: rule },
    demonstration: { ...pass, evidence: positive },
    distinction: { ...pass, evidence: negative },
    nonExample: { ...pass, evidence: negative, reason: "An unpaired sock rules out evenness." },
  };
  function judge(change: object, end = negative) {
    const llm = fakeLlm(() => JSON.stringify({ ...verdict, ...change }));
    return reviewInstruction(
      llm.llm,
      "judge",
      "instruction",
      plan,
      [rule, positive, end].join("\n\n"),
    );
  }
  return { course, design, judge };
}

it("reserves the pair for fresh short concepts", () => {
  const course = fixtureCourse();
  const mode = "paired";
  expect(designBrief(course, cell, { mode }).paired).toBeUndefined();
  course.shortClips = true;
  expect(designBrief(course, cell, { mode }).paired).toBe(true);
  expect(designBrief(course, cell, { mode: "anchored" }).paired).toBeUndefined();
  expect(designBrief(course, { kind: "lesson", id: "T-1.A" }, { mode }).paired).toBeUndefined();
  topicOf(course, cell.id).type = "procedure";
  expect(designBrief(course, cell, { mode }).paired).toBeUndefined();
});

it("checks the stored rule, approvals and sibling exclusions again before writing", async () => {
  const { course, design } = await paired();
  const demo = design.demonstration;
  if (!demo?.nonExample) throw new Error("Missing pair");
  const apply = () => applyDesign(course, cell, design, { mode: "paired" });
  const original = demo.review;
  demo.review = { ...original, decision: { pass: false, reason: "Vague objective" } };
  expect(apply).toThrow("Vague objective");
  demo.review = { ...original, nonExample: undefined };
  expect(apply).toThrow();
  demo.review = original;
  demo.nonExample.change = "Use an example of beta instead.";
  expect(apply).toThrow(/reserved/);
  delete design.selection.rule;
  expect(apply).toThrow(/decision rule/);
});

it("requires both new verdicts with the full, correctly placed script paragraphs", async () => {
  const { judge } = await paired();
  expect((await judge({})).pass).toBe(true);
  for (const change of [
    { rule: undefined },
    { nonExample: undefined },
    { rule: { ...pass, evidence: positive } },
    { nonExample: { ...pass, evidence: "Five socks" } },
    { nonExample: { ...pass, evidence: null } },
  ])
    await expect(judge(change)).rejects.toBeInstanceOf(InvalidModelReply);
});

it("blocks an omitted or repeated non-example even when all facts pass", async () => {
  const { judge } = await paired();
  const missing = { pass: false, reason: "Show what changes.", evidence: null };
  expect(await judge({ nonExample: missing })).toMatchObject({
    pass: false,
    detail: "nonExample: Show what changes.",
  });
  const copy = { ...pass, evidence: rule };
  expect((await judge({ distinction: copy, nonExample: copy }, rule)).pass).toBe(false);
});
