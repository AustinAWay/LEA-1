import { closeSync, mkdirSync, mkdtempSync, openSync, unlinkSync, writeFileSync } from "node:fs";
import { join, relative } from "node:path";
import type { CostEvent } from "../../../src/pipeline/cost/cost-event.ts";
import type { GoalOutput } from "../../../src/pipeline/goal/goal.ts";
import { writeFileAtomic, writeJsonAtomic } from "../../../src/pipeline/run/json-file.ts";
import type { ProductionArgs, Stage } from "./args.ts";
import { seal } from "./integrity.ts";

interface UnpricedSessionCall {
  driver: "session";
  requestId: string;
  agent: CostEvent["agent"];
  priced: false;
  usd: null;
}

interface Finished {
  status: "stopped" | "ready" | "blocked";
  stage: Stage;
  reason?: string;
}

function outputFor(dir: string, files: Set<string>, log: (line: string) => void): GoalOutput {
  return {
    write(name, data) {
      writeJsonAtomic(join(dir, name), data);
      files.add(name);
    },
    writeText(name, text) {
      writeFileAtomic(join(dir, name), text);
      files.add(name);
    },
    log,
  };
}

function productionMode(args: ProductionArgs) {
  if (args.input.course && args.through === "prompts") return "prepare";
  if (args.session) return "session";
  return args.replay ? "replay" : "live";
}

function attempt(args: ProductionArgs, log: (line: string) => void) {
  const { out } = args;
  const root = join(out, "runs");
  mkdirSync(root, { recursive: true });
  const dir = mkdtempSync(join(root, "run-"));
  const startedAt = new Date().toISOString();
  const relativePath = relative(out, dir);
  const files = new Set<string>();
  const costs = new Map<string, CostEvent | UnpricedSessionCall>();
  const output = outputFor(dir, files, log);
  let stage: Stage = args.input.goal ? "scope" : "prompts";
  const update = (
    result?: Finished | { status: "failed"; stage: Stage },
    integrity?: Awaited<ReturnType<typeof seal>>,
  ) => {
    const events = [...costs.values()];
    const state = {
      format: "production-run-v1",
      language: args.language,
      directory: relativePath,
      startedAt,
      ...(result
        ? { ...result, finishedAt: new Date().toISOString() }
        : { status: "running", stage }),
      target: args.through,
      mode: productionMode(args),
      limits: args.depth,
      files: [...files],
      ...(integrity && { integrity }),
      accounting: {
        calls: events.length,
        unpriced: events.filter((e) => !e.priced).length,
        usd: events.reduce((sum, e) => sum + (e.usd ?? 0), 0),
      },
    };
    writeJsonAtomic(join(dir, "run.json"), state);
    writeJsonAtomic(join(out, "production.json"), state);
  };
  log(`run: ${dir}`);
  return {
    dir,
    output,
    include: (...names: string[]) => {
      for (const name of names) files.add(name);
    },
    record: (event: CostEvent | UnpricedSessionCall) => {
      costs.set(event.requestId, event);
    },
    step(next: Stage) {
      stage = next;
      update();
    },
    async finish(result?: Finished) {
      output.write("stage-costs.json", [...costs.values()]);
      update(result ?? { stage, status: "failed" }, result ? await seal(dir) : undefined);
    },
  };
}

export type Attempt = ReturnType<typeof attempt>;

export async function runInWorkspace(
  args: ProductionArgs,
  log: (line: string) => void,
  work: (run: Attempt) => Promise<Finished>,
) {
  mkdirSync(args.out, { recursive: true });
  const lock = join(args.out, ".produce.lock");
  const file = openSync(lock, "wx");
  try {
    writeFileSync(file, String(process.pid));
    const run = attempt(args, log);
    run.step(args.input.goal ? "scope" : "prompts");
    try {
      const result = await work(run);
      await run.finish(result);
      if (result.reason) log(`${result.stage}: ${result.reason}`);
      return result.status === "blocked" ? 1 : 0;
    } catch (error) {
      await run.finish();
      throw error;
    }
  } finally {
    closeSync(file);
    unlinkSync(lock);
  }
}
