import { join } from "node:path";
import { type AtomDeps, checkerCompany } from "../../../src/pipeline/atoms/deps.ts";
import type { Course } from "../../../src/pipeline/course/types.ts";
import { houseLint } from "../../../src/pipeline/gates/index.ts";
import { inSpanish } from "../../../src/pipeline/language.ts";
import type { ModelRunner } from "../../../src/pipeline/model/types.ts";
import { modelChoiceFrom } from "../../../src/pipeline/models.ts";
import type { ScriptDesign } from "../../../src/pipeline/prompts/design-schema.ts";
import { parseRunArgs } from "../../../src/pipeline/run/args.ts";
import type { FinalsCell } from "../../../src/pipeline/run/finals.ts";
import { sha256 } from "../../../src/pipeline/run/inputs-hash.ts";
import { runPipeline } from "../../../src/pipeline/run/run-pipeline.ts";
import { playOrder } from "../../../src/pipeline/run/scripts/play-order.ts";
import { wireRunDepsWith } from "../../../src/pipeline/run/wiring.ts";
import { checkCell } from "../../../src/pipeline/video/motion/narration.ts";
import type { ProductionArgs } from "./args.ts";
import { reasoningFor } from "./reasoning.ts";
import { directInstruction, sessionSource, usesDesign } from "./recipe.ts";
import { sessionReviewers } from "./session.ts";
import type { Attempt } from "./workspace.ts";
import {
  contextualPrompt,
  designWriter,
  prepareWriter,
  writerFor,
  writerProfile,
} from "./writer-inputs.ts";

function screenRecord(final: FinalsCell) {
  const text = final.script ?? "";
  return {
    id: final.id,
    sha256: sha256(text),
    house: houseLint(text, final.kind),
    screen: final.gates.outputScreen,
  };
}

function blocked(reason: string) {
  return { ready: false, reason } as const;
}

function missingReview(cell: FinalsCell) {
  const required = [
    "coverage",
    "directInstruction",
    "clarity",
    "instruction",
    "relevance",
    "depth",
  ];
  if (inSpanish()) required.push("spanishLanguage", "spanishReadability");
  if (cell.kind === "topic") required.push("demonstration");
  return required.some((name) => !cell.gates[name]?.pass);
}

async function release(course: Course, run: Attempt, finals: FinalsCell[], session: boolean) {
  const byId = new Map(finals.map((cell) => [cell.id, cell]));
  const order = await playOrder(course.file, (id) => byId.get(id));
  const failed = finals.filter((f) => f.screen === "failed");
  if (failed.length) {
    run.output.write("06-screens.json", finals.map(screenRecord));
    return blocked(`Output screen failed for ${failed.map((c) => c.id).join(", ")}`);
  }
  const incomplete = order.scripts.filter(
    ({ cell }) => !cell.converged || cell.failed.length || cell.escalation || cell.judges !== 4,
  );
  const rejected = [
    ...order.missing,
    ...order.heldOut,
    ...order.overridden,
    ...order.screenErrors,
    ...incomplete.map(({ cell }) => cell.id),
  ];
  if (rejected.length || !order.scripts.length || finals.length !== order.scripts.length)
    return blocked(`Missing or unapproved scripts: ${rejected.join(", ")}`);
  const stems = new Set<string>();
  const checks = [];
  const transcripts = [];
  for (const { cell, text } of order.scripts) {
    checkCell(cell);
    const final = byId.get(cell.id);
    if (!final || stems.has(cell.stem)) throw new Error(`Invalid playback slot ${cell.id}`);
    stems.add(cell.stem);
    checks.push(screenRecord(final));
    const provenance = session ? sessionReviewers : {};
    transcripts.push({
      text,
      cell: { ...cell, ...provenance, screenedScriptSha256: sha256(text) },
    });
  }
  run.output.write("06-screens.json", checks);
  return { ready: true, transcripts } as const;
}

function executionMode(args: ProductionArgs, deps: AtomDeps) {
  const offline = args.session || !!args.replay;
  if (offline !== (deps.driver === "recorded"))
    throw new Error("Select a live model driver or supply an explicit session or replay");
  if (args.session) return "SESSION";
  return args.replay ? "REPLAY" : "LIVE";
}

export async function writeCourse(
  course: Course,
  run: Attempt,
  deps: AtomDeps,
  args: ProductionArgs,
) {
  const mode = directInstruction(args);
  const goals = reasoningFor(course, run.dir, mode);
  const designs = new Map<string, ScriptDesign>();
  const options = parseRunArgs(
    [
      "--course",
      course.path,
      "--out",
      "writing",
      "--live",
      "--concurrency",
      String(typeof mode === "string" ? 1 : args.concurrency),
    ],
    run.dir,
  );
  const runner: ModelRunner = async (request) => {
    const answer = await deps.runner(request);
    checkerCompany(deps, request.agent, answer.model);
    return answer;
  };
  const wire = wireRunDepsWith(
    () => ({ driver: deps.driver, runner, layer: deps.layer }),
    deps.choice,
    { format: writerProfile.format },
  );
  const result = await runPipeline(options, {
    ...wire(options, course),
    buildPrompt: writerFor(mode, goals),
    ...(mode === "planned" && { contextualPrompt }),
    ...(usesDesign(mode) && {
      contextualPrompt: designWriter(
        designs,
        mode,
        modelChoiceFrom(deps.choice)("scriptJudge"),
        goals,
      ),
    }),
    execution: executionMode(args, deps),
    log: run.output.log,
  });
  if (result.stoppedEarly || !result.finals)
    return blocked(result.stoppedEarly ?? "No scripts were produced");
  const unchecked = result.finals.cells.filter((cell) => cell.converged && missingReview(cell));
  if (usesDesign(mode) && unchecked.length)
    return blocked(`Incomplete script review: ${unchecked.map((cell) => cell.id).join(", ")}`);
  const released = await release(course, run, result.finals.cells, sessionSource(args));
  if (typeof mode === "string" && released.ready) {
    const prior = new Map(released.transcripts.map(({ cell, text }) => [cell.id, text]));
    prepareWriter(course, join(run.dir, "writing"), mode, prior, designs);
  }
  return released;
}
