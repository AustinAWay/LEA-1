import { copyFileSync, existsSync, lstatSync, mkdirSync } from "node:fs";
import { join, resolve } from "node:path";
import { z } from "zod";
import {
  type DesignMode,
  designModes,
  focused,
} from "../../../src/pipeline/prompts/design-schema.ts";
import { readJsonFile } from "../../../src/pipeline/run/json-file.ts";
import { options, type ProductionArgs, rawFlags } from "./args.ts";
import { locateProduction } from "./inspect.ts";
import { verify } from "./integrity.ts";
import type { Attempt } from "./workspace.ts";

const limit = z.int().nonnegative().optional();
export const instructionMode = z.union([z.boolean(), z.enum(["planned", ...designModes])]);
export type InstructionMode = z.infer<typeof instructionMode>;

export const currentInstruction = "paired";

export function usesEarlierExamples(mode: DesignMode) {
  return mode === "sequenced" || focused(mode);
}

export function usesDesign(mode?: InstructionMode): mode is DesignMode {
  return designModes.some((name) => name === mode);
}

const recipe = z.strictObject({
  format: z.literal("lesson-replay-v1"),
  language: z.enum(["en", "es"]).default("en"),
  directInstruction: instructionMode.optional(),
  shortClips: z.boolean().optional(),
  goal: z.string().trim().min(1).nullable(),
  target: z.string().min(1),
  style: z.enum(["detailed", "simple", "rail", "academic", "diagram"]),
  questions: z.boolean().default(false),
  questionSources: z.enum(["combined", "separate"]).optional(),
  checkChoiceOverlap: z.boolean().optional(),
  concurrency: z.int().min(1).max(8),
  depth: z.object({
    prerequisites: z.enum(["teach", "assume"]).optional(),
    minPublishers: limit,
    requireBackup: z.boolean().optional(),
    maxAtoms: limit,
    maxSearches: limit,
    maxPages: limit,
  }),
});

function recordedRecipe(args: ProductionArgs) {
  if (!args.replay) return undefined;
  const path = join(args.replay, "recipe.json");
  return existsSync(path) ? recipe.parse(readJsonFile(path)) : undefined;
}

export function directInstruction(args: ProductionArgs) {
  if (args.replay) return recordedRecipe(args)?.directInstruction ?? false;
  return args.shortClips ? currentInstruction : "anchored";
}

export function practiceSettings(args: ProductionArgs) {
  const saved = recordedRecipe(args);
  return {
    sourceLayout: args.replay ? (saved?.questionSources ?? "combined") : "separate",
    checkChoiceOverlap: args.replay ? (saved?.checkChoiceOverlap ?? false) : true,
  } as const;
}

export function motionStyle(args: ProductionArgs) {
  return args.style === "academic" && !args.academic ? "diagram" : args.style;
}

const sessionRecording = z.object({
  format: z.literal("goal-recording-v1"),
  driver: z.literal("session"),
  standIn: z.literal(true),
});

export function sessionSource(args: ProductionArgs) {
  if (!args.replay) return args.session;
  const metadata = join(args.replay, "recording.json");
  return existsSync(metadata) && sessionRecording.safeParse(readJsonFile(metadata)).success;
}

export function replayRecipe(args: ProductionArgs) {
  const settings = practiceSettings(args);
  return recipe.parse({
    format: "lesson-replay-v1",
    language: args.language,
    directInstruction: directInstruction(args),
    ...(args.shortClips && { shortClips: true }),
    goal: args.input.goal ?? null,
    target: args.through,
    style: args.rail ? "rail" : motionStyle(args),
    questions: args.questions,
    ...(args.questions && { questionSources: settings.sourceLayout }),
    ...(args.questions && settings.checkChoiceOverlap && { checkChoiceOverlap: true }),
    concurrency: args.concurrency,
    depth: args.depth,
  });
}

export function saveRecipe(args: ProductionArgs, run: Attempt) {
  if (args.replay && !args.academic) return;
  if (args.input.from && args.style !== "academic") return;
  run.output.write("recordings/recipe.json", replayRecipe(args));
}

export function copyRecordings(replay: string, run: Attempt) {
  if (!lstatSync(replay).isDirectory())
    throw new Error("Replay requires a local recordings folder");
  const dir = join(run.dir, "recordings");
  mkdirSync(dir, { recursive: true });
  for (const name of [
    "model.recording.json",
    "web.recording.json",
    "embeddings.recording.json",
    "recording.json",
  ]) {
    const source = join(replay, name);
    const file = lstatSync(source, { throwIfNoEntry: false });
    if (!file) continue;
    if (!file.isFile()) throw new Error(`Replay requires a local file for ${name}`);
    copyFileSync(source, join(dir, name));
  }
  run.include("recordings");
  return dir;
}

function replayInput(dir: string, { goal, depth, style }: z.infer<typeof recipe>) {
  if (
    !goal &&
    (style === "academic" || style === "diagram") &&
    existsSync(join(dir, "source-run.json"))
  )
    return { from: dir };
  return goal
    ? {
        goal,
        ...(depth.prerequisites && { prerequisites: depth.prerequisites }),
        ...(depth.minPublishers !== undefined && { "min-publishers": String(depth.minPublishers) }),
        ...(depth.requireBackup && { "require-backup": true }),
        ...(depth.maxAtoms !== undefined && { "max-atoms": String(depth.maxAtoms) }),
        ...(depth.maxSearches !== undefined && { "atom-searches": String(depth.maxSearches) }),
        ...(depth.maxPages !== undefined && { "atom-pages": String(depth.maxPages) }),
      }
    : { course: join(dir, "course.json") };
}

function replayPresentation(
  dir: string,
  style: z.infer<typeof recipe>["style"],
  through: string,
  flags: ReturnType<typeof rawFlags>,
) {
  if (flags.academic || !["storyboard", "video"].includes(through)) return {};
  if (style === "diagram") return { style: "academic" };
  if (style === "academic")
    return flags.style !== undefined || flags.motion !== undefined
      ? {}
      : { academic: join(dir, "artwork") };
  if (style === "rail") return through === "video" ? { motion: "rail" } : {};
  return { style };
}

async function restoreRecipe(root: string, flags: ReturnType<typeof rawFlags>) {
  const { dir, state } = locateProduction(root);
  if (!state.integrity || !["ready", "stopped"].includes(state.status))
    throw new Error("Replay requires a completed run with verified recordings");
  const actual = await verify(dir, state.integrity.digest);
  if (actual.files !== state.integrity.count) throw new Error("Replay inventory is incomplete");
  const replay = join(dir, "recordings");
  const path = join(replay, "recipe.json");
  if (!existsSync(path))
    throw new Error(
      "No replay recipe. Supply the original --goal or --course with --replay <recordings>",
    );
  const saved = recipe.parse(readJsonFile(path));
  if (state.language !== saved.language)
    throw new Error("Replay language does not match the sealed recipe");
  const { target, style, concurrency, questions } = saved;
  const through = flags["stop-after"] ?? target;
  const film = through === "storyboard" || through === "video";
  return {
    ...replayInput(dir, saved),
    ...(saved.shortClips && { "short-clips": true }),
    language: saved.language,
    replay,
    concurrency: String(concurrency),
    questions: questions && (film || through === "voice" || through === "questions"),
    "stop-after": through,
    ...replayPresentation(dir, style, through, flags),
  };
}

export async function resolveProductionArgs(argv: readonly string[], cwd: string) {
  const flags = rawFlags(argv);
  if (flags.produce && flags.replay && !flags.goal && !flags.course && !flags.from) {
    const saved = await restoreRecipe(resolve(cwd, flags.replay), flags);
    if (flags.language !== undefined && flags.language !== saved.language)
      throw new Error("Replay requires the recorded language");
    return options({ ...saved, ...flags, replay: saved.replay }, cwd);
  }
  if (flags.from) {
    const { state } = locateProduction(resolve(cwd, flags.from));
    if (flags.language !== undefined && flags.language !== state.language)
      throw new Error("Resume requires the screened language");
    return options({ ...flags, language: state.language }, cwd);
  }
  if (flags.replay && !flags["short-clips"]) {
    const path = join(resolve(cwd, flags.replay), "recipe.json");
    if (existsSync(path) && recipe.parse(readJsonFile(path)).shortClips)
      return options({ ...flags, "short-clips": true }, cwd);
  }
  return options(flags, cwd);
}
