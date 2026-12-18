import { join } from "node:path";
import { z } from "zod";
import { type AtomDeps, meter } from "../../../src/pipeline/atoms/deps.ts";
import { hiddenQuestions } from "../../../src/pipeline/goal/depth/holdout.ts";
import { type TransferItem, testNarration } from "../../../src/pipeline/goal/depth/transfer.ts";
import { sha256 } from "../../../src/pipeline/run/inputs-hash.ts";
import { readJsonFile } from "../../../src/pipeline/run/json-file.ts";
import type { ProductionArgs } from "./args.ts";
import type { Verified } from "./lesson-index.ts";
import type { ApprovedScripts } from "./scripts.ts";
import { sessionTransfer } from "./session.ts";
import type { Attempt } from "./workspace.ts";

const id = z.string().min(1);
const holdout = z.object({
  format: z.literal("course-holdout-v1"),
  items: z.array(z.object({ id, text: id, answer: id, objective: id })).min(1),
});
const coverage = z.object({
  answers: z.array(z.object({ id, atoms: z.array(id).min(1) })),
});

type References = readonly Pick<Verified[number], "atom" | "id" | "role">[];
type Line = ApprovedScripts["transcripts"][number];
type ScriptSource = {
  readonly transcripts: readonly {
    readonly text: string;
    readonly cell: Pick<Line["cell"], "kind" | "id" | "screenedScriptSha256">;
  }[];
};

export function screenedTranscripts(references: References, scripts: ScriptSource) {
  const atoms = new Map(
    references
      .filter((ref) => !ref.role)
      .map((ref) => [ref.atom, ref.id.slice(0, ref.id.lastIndexOf("#"))]),
  );
  const topics = new Map<string, { id: string; text: string }>();
  for (const { cell, text } of scripts.transcripts) {
    if (cell.kind !== "topic") continue;
    if (topics.has(cell.id)) throw new Error(`transfer: duplicate topic ${cell.id}`);
    if (cell.screenedScriptSha256 !== sha256(text))
      throw new Error(`transfer: unscreened transcript ${cell.id}`);
    topics.set(cell.id, { id: cell.id, text });
  }
  return (ids: readonly string[]) => {
    const titles = new Set(ids.map((id) => atoms.get(id)));
    return [...titles].map((title) => {
      const script = title && topics.get(title);
      if (!script) throw new Error("transfer: a tested atom has no corresponding transcript");
      return script;
    });
  };
}

export function transferItems(
  dir: string,
  references: References,
  scripts: ScriptSource,
): TransferItem[] {
  const questions = holdout.parse(readJsonFile(join(dir, "02-holdout.json")));
  const links = coverage.parse(readJsonFile(join(dir, "03-coverage.json")));
  const byId = new Map(links.answers.map((a) => [a.id, a.atoms]));
  if (
    byId.size !== questions.items.length ||
    byId.size !== links.answers.length ||
    new Set(questions.items.map((q) => q.id)).size !== questions.items.length
  )
    throw new Error("transfer: missing or duplicate coverage links");
  const copied = hiddenQuestions(questions.items);
  if (scripts.transcripts.some((s) => copied(s.text)))
    throw new Error("transfer: a script repeats a hidden question");
  const transcriptFor = screenedTranscripts(references, scripts);
  return questions.items.map((item) => {
    const atoms = byId.get(item.id);
    if (!atoms) throw new Error(`transfer: missing atom selection for ${item.id}`);
    return { ...item, atoms, scripts: transcriptFor(atoms) };
  });
}

export async function measureTransfer(
  run: Attempt,
  deps: AtomDeps,
  references: Verified,
  scripts: ApprovedScripts,
  { concurrency, sessionAuthored }: Pick<ProductionArgs, "concurrency" | "sessionAuthored">,
) {
  run.step("transfer");
  const items = transferItems(run.dir, references, scripts);
  const result = await testNarration(items, meter(deps), concurrency);
  const results = sessionAuthored ? result.results.map(sessionTransfer) : result.results;
  run.output.write("06-transfer.json", { ...result, results });
  run.output.log(
    `transfer: ${result.passed}/${result.total} answers correct and supported by the narration`,
  );
  return results;
}
