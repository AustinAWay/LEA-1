import { resolve } from "node:path";
import { parseArgs } from "node:util";
import { z } from "zod";
import { type DepthOptions, GOAL_STEPS } from "../../../src/pipeline/goal/depth/run.ts";
import { MAX_CHECKED_PASSAGES } from "../../../src/pipeline/research/claims/atom-library.ts";
import { prerequisitePolicy, recordingSettings } from "../prerequisites.ts";

const RELEASE_STEPS = [
  "prompts",
  "scripts",
  "transfer",
  "questions",
  "voice",
  "storyboard",
  "video",
] as const;
const stage = z.enum([...GOAL_STEPS, ...RELEASE_STEPS]);
export type Stage = z.infer<typeof stage>;

export const usage = `Course production

  pnpm run pipeline --goal "..." --live --questions --out lesson
  pnpm run pipeline --language es --goal "..." --live --questions --out leccion
  pnpm run pipeline --goal "..." --session --sources sources.json --questions --out lesson
  pnpm run pipeline --replay lesson --out rebuilt
  pnpm run pipeline --replay lesson --academic artwork --stop-after storyboard --out preview
  pnpm run pipeline --inspect lesson --verify --quiz

  --live                                 Configured providers, may incur charges
  --language es|en                       New goals default to Spanish
  --session --sources <manifest.json>     Local HTML, AI exchange files and local narration
  --reuse-through <receipt.json>          Reuse matching replies from a sealed session
  --replay <sealed run>                   Offline rebuild using recorded inputs
  --produce --course <course.json>        Prepare writer prompts, add a mode to generate
  --produce --from <run>                  Resume screened scripts with a mode and voice
  --prerequisites teach|assume            Teach prior knowledge by default
  --max-atoms N --min-publishers N        Bound the lesson and set the evidence threshold
  --atom-searches N --atom-pages N        Bound follow-up research
  --require-backup                        Require support after losing one publisher
  --questions                             Add practice questions checked by a blind solver
  --short-clips                           Separate videos of about 30 seconds (default for new runs)
  --continuous                            Produce one continuous lesson instead
  --style detailed|simple|academic        Directed motion, simple scenes or word-timed diagrams
  --academic <folder>                     Use a local board.json and its artwork
  --concurrency 1..8                      Concurrent units of work
  --takes <directory>                     MP3 and word timings or ElevenLabs timestamp JSON per stem
  --voice <profile>                       Live voice profile, or local for session scripts
  --stop-after <stage>                    ${stage.options.join(" → ")}

  --inspect <run> [--verify]
    --quiz | --question <id> | --atom <id> | --publishers | --without-publisher <domain>
    --at <seconds> | --frame <number> [--still <frame.png|frame.svg>]`;

function count(flag: string, raw: string | undefined, fallback: number) {
  if (raw === undefined) return fallback;
  if (!/^\d+$/u.test(raw) || !Number.isSafeInteger(Number(raw)))
    throw new Error(`--${flag} expects a nonnegative integer`);
  return Number(raw);
}

function inputFrom(v: Flags, cwd: string) {
  const { goal, course, from } = v;
  if (from) {
    if (goal || course || !v.produce)
      throw new Error("Use --produce --from without --goal or --course");
    return { from: resolve(cwd, from) };
  }
  if (!!course === !!goal) throw new Error("Supply one --goal or --course");
  return course ? { course: resolve(cwd, course.trim()) } : { goal: goal?.trim() ?? "" };
}

export function rawFlags(argv: readonly string[]) {
  const { values: v } = parseArgs({
    args: [...argv],
    options: {
      goal: { type: "string" },
      language: { type: "string" },
      course: { type: "string" },
      from: { type: "string" },
      out: { type: "string" },
      deep: { type: "boolean" },
      produce: { type: "boolean" },
      "short-clips": { type: "boolean" },
      continuous: { type: "boolean" },
      questions: { type: "boolean" },
      live: { type: "boolean" },
      session: { type: "boolean" },
      sources: { type: "string" },
      "reuse-through": { type: "string" },
      motion: { type: "string" },
      style: { type: "string" },
      academic: { type: "string" },
      prerequisites: { type: "string" },
      replay: { type: "string" },
      "stop-after": { type: "string" },
      "atom-searches": { type: "string" },
      "atom-pages": { type: "string" },
      "max-atoms": { type: "string" },
      "min-publishers": { type: "string" },
      "require-backup": { type: "boolean" },
      concurrency: { type: "string" },
      voice: { type: "string" },
      takes: { type: "string" },
    },
  });
  const nonempty = [
    "replay",
    "voice",
    "takes",
    "goal",
    "course",
    "from",
    "sources",
    "academic",
  ] as const;
  for (const key of nonempty) {
    if (v[key] !== undefined && !v[key].trim()) throw new Error(`Supply a value for --${key}`);
  }
  return v;
}

type Flags = ReturnType<typeof rawFlags>;

function validateSession(v: Flags) {
  if (!v.produce || v.live || v.replay)
    throw new Error("--session requires --produce without --live or --replay");
  if (v.voice && (v.voice !== "local" || v.takes || v.motion))
    throw new Error("--session supports --voice local without --takes or --motion");
  if (v.goal && !v.sources)
    throw new Error("Supply --sources <manifest.json> for a session goal, or use --course");
}

function sessionStage(v: Flags) {
  validateSession(v);
  if ((v.goal && !v.takes) || v.voice) {
    const through = v["stop-after"] ?? "video";
    if (v.voice && !["voice", "storyboard", "video"].includes(through))
      throw new Error("--voice local requires voice, storyboard or video");
    return through;
  }
  if (!v.takes) {
    if (v.motion || v.from || (v["stop-after"] && v["stop-after"] !== "scripts"))
      throw new Error("Supply --takes or --voice local to continue past scripts");
    return "scripts";
  }
  const through = v["stop-after"] ?? "video";
  if (!["voice", "storyboard", "video"].includes(through))
    throw new Error("Session --takes requires voice, storyboard or video");
  return through;
}

function validateLocalInputs(v: Flags) {
  if (v["reuse-through"] !== undefined && (!v.session || !v["reuse-through"].trim()))
    throw new Error("--reuse-through needs --session and the last receipt to reuse");
  if (v.sources && !(v.session && v.goal))
    throw new Error("--sources requires --session with --goal");
}

function writingStage(v: Flags) {
  validateLocalInputs(v);
  if (v.session) return sessionStage(v);
  const prepare = v.produce && v.course && !v.live && !v.replay;
  if (
    prepare &&
    (v.motion || v.voice || v.takes || (v["stop-after"] && v["stop-after"] !== "prompts"))
  )
    throw new Error(
      "Preparing LEA inputs stops at prompts. Use --live or --session to generate scripts",
    );
  if (!prepare && Boolean(v.live) === Boolean(v.replay))
    throw new Error(
      "Choose --replay <recordings> for a local run or --live for configured services",
    );
  if (v.voice && (v.replay || v.takes))
    throw new Error("--voice needs live synthesis without --takes");
  return prepare ? "prompts" : v["stop-after"];
}

function usesQuestionBank(v: Flags, through: Stage) {
  const questions = through === "questions" || !!v.questions;
  if (
    questions &&
    (!v.produce || !v.goal || !["questions", "voice", "storyboard", "video"].includes(through))
  )
    throw new Error("Question banks require --produce --goal through at least the questions stage");
  return questions;
}

function presentation(v: Flags, through: Stage, cwd: string, fallback: "academic" | "detailed") {
  const film = through === "storyboard" || through === "video";
  if (v.academic !== undefined) {
    if (!v.produce || !film || v.style !== undefined || v.motion !== undefined)
      throw new Error(
        "--academic requires storyboard or video production without --style or --motion",
      );
    return { style: "academic", academic: resolve(cwd, v.academic), rail: false } as const;
  }
  if (
    v.motion !== undefined &&
    (v.motion !== "rail" || !v.produce || !(v.course || v.from) || through !== "video")
  )
    throw new Error(
      "--motion rail requires --produce and the matching --course through the video stage",
    );
  if (v.from && through !== "voice" && !film) throw new Error("--from resumes after scripts");
  if (v.style !== undefined && (v.motion || !film))
    throw new Error("--style requires storyboard or video without --motion rail");
  const style = z.enum(["detailed", "simple", "academic"]).parse(v.style ?? fallback);
  return { style, academic: null, rail: v.motion === "rail" };
}

export function productionArgs(argv: readonly string[], cwd: string) {
  return options(rawFlags(argv), cwd);
}

function languageFlags(flags: Flags, saved: ReturnType<typeof recordingSettings>) {
  if (saved?.language && flags.language && flags.language !== saved.language)
    throw new Error("Replay requires the recorded language");
  const fallback = flags.goal && !flags.replay ? "es" : "en";
  const language = z.enum(["en", "es"]).parse(saved?.language ?? flags.language ?? fallback);
  const v = { ...flags, language };
  if (language === "es" && v.motion)
    throw new Error("Use --style academic, simple or detailed for Spanish lessons");
  return v;
}

function productionConcurrency(v: Flags) {
  const concurrency = count("concurrency", v.concurrency, 3);
  if (concurrency < 1 || concurrency > 8) throw new Error("--concurrency must be between 1 and 8");
  return concurrency;
}

function defaultStyle(v: Flags, shortClips: boolean) {
  return shortClips || (v.from && !v.replay) ? "academic" : "detailed";
}

function shortVideos(v: Flags, goalStep: boolean) {
  if (v.continuous && (v["short-clips"] || v.from || v.replay || v.motion || !v.produce))
    throw new Error(
      "--continuous requires a fresh goal or course without --short-clips or --motion rail",
    );
  if (v["short-clips"] && (!v.produce || v.motion || v.from))
    throw new Error("--short-clips requires a production goal or course without --motion rail");
  return (
    v["short-clips"] ??
    Boolean(v.produce && !v.from && !v.motion && !v.replay && !v.continuous && !goalStep)
  );
}

export function options(flags: Flags, cwd: string) {
  const replay = flags.replay ? resolve(cwd, flags.replay) : null;
  const saved = recordingSettings(replay);
  const v = languageFlags(flags, saved);
  const through = stage.parse(writingStage(v) ?? (v.produce ? "video" : "course"));
  const questions = usesQuestionBank(v, through);
  const goalStep = GOAL_STEPS.find((s) => s === through);
  const shortClips = shortVideos(v, Boolean(goalStep));
  const visual = presentation(v, through, cwd, defaultStyle(v, shortClips));
  if (!v.out?.trim()) throw new Error("Supply --out <directory>");
  const input = inputFrom(v, cwd);
  validateDepth(v, goalStep, through);
  const concurrency = productionConcurrency(v);
  const depth = researchOptions(v, goalStep ?? "course", saved);
  return {
    input,
    through,
    language: v.language,
    session: v.session ?? false,
    ...(shortClips && { shortClips: true }),
    sessionAuthored: !!v.session || saved?.driver === "session",
    sources: v.sources ? resolve(cwd, v.sources) : null,
    reuse: v["reuse-through"] ? resolve(cwd, v["reuse-through"]) : null,
    ...visual,
    questions,
    depth,
    concurrency,
    out: resolve(cwd, v.out),
    takes: v.takes ? resolve(cwd, v.takes) : null,
    replay,
    voice: v.voice && !v.session ? resolve(cwd, v.voice) : null,
  };
}

function validateDepth(v: Flags, goalStep: DepthOptions["through"] | undefined, through: Stage) {
  if (!v.produce && !goalStep) throw new Error("Use --produce to continue beyond the course");
  if (
    (v.course || v.from) &&
    (goalStep ||
      through === "transfer" ||
      v.prerequisites !== undefined ||
      v.deep ||
      v["max-atoms"] ||
      v["atom-searches"] ||
      v["atom-pages"] ||
      v["require-backup"] ||
      v["min-publishers"])
  )
    throw new Error("--course starts at scripts. Use --goal for research and atomization.");
}
function researchOptions(
  v: Flags,
  through: DepthOptions["through"],
  saved: ReturnType<typeof recordingSettings>,
): DepthOptions {
  const minPublishers = count("min-publishers", v["min-publishers"], 3);
  if (minPublishers < 2 || minPublishers > MAX_CHECKED_PASSAGES)
    throw new Error(`--min-publishers must be between 2 and ${MAX_CHECKED_PASSAGES}`);
  const prerequisites = v.goal ? prerequisitePolicy(v.prerequisites, saved) : undefined;
  if (through === "prerequisites" && prerequisites === "assume")
    throw new Error("--stop-after prerequisites requires --prerequisites teach");
  return {
    through,
    ...(prerequisites && { prerequisites }),
    minPublishers,
    ...(v["require-backup"] && { requireBackup: true }),
    ...(v["atom-searches"] !== undefined && {
      maxSearches: count("atom-searches", v["atom-searches"], 0),
    }),
    ...(v["atom-pages"] !== undefined && { maxPages: count("atom-pages", v["atom-pages"], 0) }),
    ...(v["max-atoms"] !== undefined && { maxAtoms: count("max-atoms", v["max-atoms"], 0) }),
  };
}

export type ProductionArgs = ReturnType<typeof productionArgs>;
