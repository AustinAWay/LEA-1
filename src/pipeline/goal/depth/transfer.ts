import { z } from "zod";
import { askAgent } from "../../atoms/ask.ts";
import { checkerCompany, type Metered } from "../../atoms/deps.ts";
import { PromptBlock } from "../../atoms/prompt.ts";
import { toolFor } from "../../atoms/records.ts";
import { findWebAddresses } from "../../gates/output-screen.ts";
import { inSpanish } from "../../language.ts";
import { spanishProse } from "../../reading/spanish.ts";
import { cleanPageText } from "../../research/clean.ts";
import { sha256 } from "../../run/inputs-hash.ts";
import { mapPool } from "../../run/pool.ts";

const text = z.string().trim().min(1).max(4000);
const safe = text.refine((s) => !cleanPageText(s).suspect && !findWebAddresses(s).length);
const solution = z.strictObject({
  answer: safe.or(z.literal("")),
  missing: safe.or(z.literal("")),
  support: z
    .array(z.strictObject({ script: z.string().regex(/^s[1-9]\d*$/u), quote: text.max(800) }))
    .max(16),
});
const grade = z.strictObject({ correct: z.boolean(), supported: z.boolean(), reason: safe });
const solveTool = toolFor(
  "solve_from_narration",
  "Solve one task from a lesson transcript",
  solution,
);
const gradeTool = toolFor("grade_transfer", "Assess the answer and its support separately", grade);
type Solution = z.infer<typeof solution>;

interface Transcript {
  readonly id: string;
  readonly text: string;
}

export interface TransferItem {
  readonly id: string;
  readonly objective: string;
  readonly text: string;
  readonly answer: string;
  readonly atoms: readonly string[];
  readonly scripts: readonly Transcript[];
}

function supportFor(scripts: readonly Transcript[], answer: Solution) {
  const used = new Set<string>();
  return answer.support.map(({ script, quote }) => {
    const segment = scripts[Number(script.slice(1)) - 1];
    if (!segment) return null;
    const at = segment.text.indexOf(quote);
    const key = `${script}:${at}`;
    if (at < 0 || at !== segment.text.lastIndexOf(quote) || used.has(key)) return null;
    used.add(key);
    return {
      cell: segment.id,
      scriptSha256: sha256(segment.text),
      quote,
      start: at,
      end: at + quote.length,
    };
  });
}

function problem(scripts: readonly Transcript[], answer: Solution) {
  if (answer.missing)
    return answer.answer || answer.support.length
      ? "Do not guess when a teaching step is missing"
      : null;
  if (!answer.answer || !answer.support.length)
    return "Provide the solution and exact spoken evidence";
  if (inSpanish()) {
    const issue = spanishProse(answer.answer);
    if (issue) return issue;
  }
  return supportFor(scripts, answer).includes(null)
    ? "Every quote must name its script and occur there exactly once"
    : null;
}

const packet = (input: unknown) => PromptBlock.fenced("course", JSON.stringify(input));

function solve(item: TransferItem, meter: Metered) {
  const { text } = item;
  const scripts = item.scripts.map((s, i) => ({ label: `s${i + 1}`, text: s.text }));
  return askAgent(meter, {
    agent: "questionSolver",
    promptFolder: "sealed",
    prompt: "solve-from-narration-v1.md",
    values: { material: packet({ question: text, scripts }) },
    tool: solveTool,
    record: solution,
    retryFeedback: true,
    label: "transfer solve",
    maxTokens: 2800,
    validate: (answer) => problem(item.scripts, answer),
  });
}

async function testItem(item: TransferItem, meter: Metered) {
  const { id, atoms, text, objective } = item;
  const result = await solve(item, meter);
  const solver = checkerCompany(meter, "questionSolver", result.model);
  const support = supportFor(item.scripts, result.value).filter((s) => s !== null);
  const answer = result.value.answer;
  const base = {
    id,
    objective,
    atoms,
    question: text,
    solver,
    solverModel: result.model,
    answer,
    support,
  };
  if (result.value.missing)
    return { ...base, passed: false, reason: result.value.missing, grader: null };
  const checked = await askAgent(meter, {
    agent: "freeResponseGrader",
    promptFolder: "sealed",
    prompt: "grade-transfer-v1.md",
    values: {
      evidence: packet({
        question: text,
        reference: item.answer,
        answer,
        quotes: support.map((s) => s.quote),
      }),
    },
    tool: gradeTool,
    record: grade,
    retryFeedback: true,
    label: "grade transfer",
    maxTokens: 1200,
  });
  const grader = checkerCompany(meter, "freeResponseGrader", checked.model);
  if (solver !== "stand-in" && solver === grader)
    throw new Error("transfer: the solver cannot grade its own answer");
  const { correct, supported, reason } = checked.value;
  return {
    ...base,
    correct,
    supported,
    passed: correct && supported,
    grader,
    graderModel: checked.model,
    reason,
  };
}

export async function testNarration(
  items: readonly TransferItem[],
  meter: Metered,
  concurrency: number,
) {
  if (
    !items.length ||
    items.some((i) => !i.scripts.length || !i.atoms.length) ||
    new Set(items.map((i) => i.id)).size !== items.length
  )
    throw new Error("transfer: expected unique questions with linked atoms and scripts");
  const results = await mapPool(items, concurrency, async (item) => {
    meter.signal?.throwIfAborted();
    return testItem(item, meter);
  });
  const passed = results.filter((r) => r.passed).length;
  return { format: "narration-transfer-v1", total: items.length, passed, results };
}
