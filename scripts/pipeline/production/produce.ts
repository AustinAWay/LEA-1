import { readFileSync } from "node:fs";
import { join } from "node:path";
import { loadCourse } from "../../../src/pipeline/course/load-course.ts";
import type { Course } from "../../../src/pipeline/course/types.ts";
import { type CourseMaterial, deepGoal } from "../../../src/pipeline/goal/depth/run.ts";
import { withContentLanguage } from "../../../src/pipeline/language.ts";
import type { BankedQuestion } from "../../../src/pipeline/questions/bank.ts";
import { prepareAcademic } from "../../../src/pipeline/video/motion/academic.ts";
import { directMotion } from "../../../src/pipeline/video/motion/director.ts";
import { renderMotion, renderProofs } from "../../../src/pipeline/video/motion/render.ts";
import { simpleStoryboard } from "../../../src/pipeline/video/motion/simple.ts";
import { motionBrief } from "../../../src/pipeline/video/motion/storyboard.ts";
import type { Narration } from "../../../src/pipeline/video/motion/timeline.ts";
import { goalStages } from "../goal-run.ts";
import type { ProductionArgs } from "./args.ts";
import { planPlayback, playbackIndex } from "./clips.ts";
import { locateProduction } from "./inspect.ts";
import { lessonIndex, type Verified } from "./lesson-index.ts";
import { narrate } from "./narrate.ts";
import { type Exam, exportPractice } from "./practice.ts";
import { productionProviders } from "./providers.ts";
import { buildPracticeBank } from "./questions.ts";
import {
  copyRecordings,
  directInstruction,
  motionStyle,
  practiceSettings,
  resolveProductionArgs,
  saveRecipe,
} from "./recipe.ts";
import { verifyReferences } from "./references.ts";
import { fromScripts } from "./resume.ts";
import { reusableAnswers } from "./reuse.ts";
import {
  makeScripts,
  prepareScripts,
  publishResumed,
  type ApprovedScripts as Scripts,
} from "./scripts.ts";
import { productionSession, sessionReviews } from "./session.ts";
import { measureTransfer } from "./transfer.ts";
import { type Attempt, runInWorkspace } from "./workspace.ts";

interface Context {
  readonly args: ProductionArgs;
  readonly run: Attempt;
  readonly providers: ReturnType<typeof productionProviders | typeof productionSession>;
}

interface Assessment {
  readonly references: Verified | null;
  readonly exam: Exam;
  readonly bank: readonly BankedQuestion[];
}

const supplied: Assessment = { references: null, exam: [], bank: [] };

async function storyboard(
  { args, providers, run }: Context,
  course: Course,
  takes: readonly Narration[],
  scripts: Scripts,
) {
  if (args.academic) {
    const board = await prepareAcademic(takes, args.academic, join(run.dir, "artwork"));
    run.include("artwork");
    return { board, reviews: [] };
  }
  if (args.style === "simple")
    return { board: simpleStoryboard(takes, course.topicById, scripts.plans), reviews: [] };
  return directMotion(takes, providers.writer ?? providers.deps, args.concurrency, args.style);
}

async function film(
  ctx: Context,
  course: Course,
  takes: readonly Narration[],
  scripts: Scripts,
  assessment: Assessment,
) {
  const { args, run } = ctx;
  if (args.rail) {
    const { produceRail } = await import("../rail/production.ts");
    return produceRail(run, takes);
  }
  run.step("storyboard");
  const directed = await storyboard(ctx, course, takes, scripts);
  const playback = planPlayback(takes, directed.board, course.file.courseName, course.shortClips);
  const { plan } = playback;
  const index = playbackIndex(lessonIndex(plan, scripts, assessment.references), playback.clips);
  run.output.write("lesson.sources.json", index);
  exportPractice(run, index, assessment.exam, plan.narrations, assessment.bank);
  const reviews = args.sessionAuthored ? sessionReviews(directed.reviews) : directed.reviews;
  run.output.write("08-reviews.json", reviews);
  run.output.write("08-storyboard.json", plan.board);
  run.output.write("08-motion.json", plan.report);
  run.output.write("clips.json", playback.index);
  await renderProofs(plan, join(run.dir, "proofs"));
  run.include("proofs");
  if (args.through === "storyboard") return { status: "stopped", stage: "storyboard" } as const;
  run.step("video");
  for (const video of playback.videos) {
    const result = await renderMotion(video.plan, {
      language: args.language,
      audioDir: join(run.dir, "audio"),
      outPath: join(run.dir, `${video.stem}.mp4`),
      title: video.title,
      concurrency: args.concurrency,
    });
    run.include(
      ...Object.keys(result.sha256).map((suffix) => `${video.stem}${suffix}`),
      `${video.stem}.manifest.json`,
    );
    run.output.log(
      `video: ${video.stem}.mp4, ${result.shots} shots, ${result.frames} frames, ${result.seconds.toFixed(2)} seconds`,
    );
  }
  return { status: "ready", stage: "video" } as const;
}

export async function generate(ctx: Context) {
  const { args, run, providers } = ctx;
  if (args.input.from !== undefined) {
    const { course, transcripts } = await fromScripts(run, args.input.from, !!args.replay);
    const scripts = publishResumed(run, course, transcripts);
    return finishLesson(ctx, course, scripts, supplied);
  }
  if (args.input.course !== undefined) {
    run.output.writeText("course.json", readFileSync(args.input.course, "utf8"));
    return produceLesson(ctx, null);
  }
  const stages = goalStages(providers.deps);
  const result = await deepGoal(args.input.goal, stages, {
    deps: providers.deps,
    options: args.depth,
    ...(args.shortClips && { shortClips: true }),
    out: run.output,
    step: run.step,
  });
  if (result.status !== "ready") return result;
  const refs = verifyReferences(run.dir, result.courseHash, providers.webRecording());
  const quotes = refs.reduce((total, item) => total + item.sources.length, 0);
  run.output.log(
    `sources: checked ${quotes} quotations for ${refs.length} course atoms against recorded pages`,
  );
  if (args.through === "course")
    return { status: result.status, stage: result.stage, courseHash: result.courseHash };
  return produceLesson(ctx, { references: refs, material: result.material });
}

function writingCourse(run: Attempt, args: ProductionArgs) {
  const course = loadCourse(join(run.dir, "course.json"));
  if (args.shortClips) course.shortClips = true;
  return course;
}

async function produceLesson(
  ctx: Context,
  researched: { references: Verified; material: CourseMaterial } | null,
) {
  const { args, run, providers } = ctx;
  const course = writingCourse(run, args);
  const writer = prepareScripts(run, course, directInstruction(args));
  if (args.through === "prompts") return { status: "stopped", stage: "prompts" } as const;
  const scripts = await makeScripts(args, run, providers.deps, writer);
  if (!scripts.ready)
    return { status: "blocked", stage: "scripts", reason: scripts.reason } as const;
  if (args.through === "scripts") return { status: "stopped", stage: "scripts" } as const;
  if (!researched) return finishLesson(ctx, writer, scripts, supplied);
  const { references, material } = researched;
  const exam = await measureTransfer(run, providers.deps, references, scripts, args);
  if (exam.some((q) => !q.passed))
    return {
      status: "blocked",
      stage: "transfer",
      reason: "The scripts did not teach every tested objective",
    } as const;
  if (args.through === "transfer") return { status: "stopped", stage: "transfer" } as const;
  const bank = args.questions
    ? await buildPracticeBank(
        run,
        providers.deps,
        { material, references, scripts, exam, ...practiceSettings(args) },
        args.concurrency,
      )
    : null;
  if (bank && (!bank.accepted.length || bank.missing.length))
    return {
      status: "blocked",
      stage: "questions",
      reason: "Not every taught claim has a solved practice question",
    } as const;
  if (args.through === "questions" && bank) {
    const facts = references.filter((ref) => ref.role !== "misconception");
    const corrections = references.filter((ref) => ref.role === "misconception");
    run.output.write("lesson.sources.json", { format: "practice-index-v1", facts, corrections });
    exportPractice(run, { parts: null, facts }, exam, [], bank.accepted);
    return { status: "stopped", stage: "questions" } as const;
  }
  return finishLesson(ctx, writer, scripts, { references, exam, bank: bank?.accepted ?? [] });
}

async function finishLesson(
  ctx: Context,
  course: Course,
  scripts: Scripts,
  assessment: Assessment,
) {
  const { run, args } = ctx;
  const takes = await narrate({ args, run, layer: ctx.providers.deps.layer }, course, scripts);
  run.output.write("08-brief.json", motionBrief(takes, motionStyle(args)));
  if (args.through === "voice") return { status: "stopped", stage: "voice" } as const;
  return film(ctx, course, takes, scripts, assessment);
}

export async function runProduction(
  argv: readonly string[],
  cwd: string,
  log: (line: string) => void,
) {
  const args = await resolveProductionArgs(argv, cwd);
  if (args.input.from) args.input.from = locateProduction(args.input.from).dir;
  return withContentLanguage(args.language, () =>
    runInWorkspace(args, log, async (run) => {
      if (args.input.course && args.through === "prompts") {
        run.output.writeText("course.json", readFileSync(args.input.course, "utf8"));
        prepareScripts(run, writingCourse(run, args));
        return { status: "stopped", stage: "prompts" };
      }
      const reuse = args.reuse ? await reusableAnswers(args.reuse) : undefined;
      const replay = args.academic && args.replay ? copyRecordings(args.replay, run) : args.replay;
      const providers = args.session
        ? productionSession(args, run, reuse)
        : productionProviders({ ...args, replay }, run);
      try {
        return await generate({ args, run, providers });
      } finally {
        providers.save();
        saveRecipe(args, run);
      }
    }),
  );
}
