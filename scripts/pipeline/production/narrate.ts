import { join } from "node:path";
import { env } from "../../../src/framework/env.ts";
import type { Course } from "../../../src/pipeline/course/types.ts";
import { courseLexicon } from "../../../src/pipeline/display/pronunciation.ts";
import type { ToolLayer } from "../../../src/pipeline/tools/layer.ts";
import { loadNarrations } from "../../../src/pipeline/video/motion/narration.ts";
import { locatePractice } from "../../../src/pipeline/video/motion/practice.ts";
import { voiceScripts } from "../voice-scripts.ts";
import type { ProductionArgs } from "./args.ts";
import { elevenLabsProfile, elevenLabsVoice } from "./elevenlabs-live.ts";
import type { ApprovedScripts as Scripts } from "./scripts.ts";
import { indexTakes, restoreTakes } from "./takes.ts";
import type { Attempt } from "./workspace.ts";

interface VoiceContext {
  args: ProductionArgs;
  run: Attempt;
  layer: ToolLayer;
}

async function synthesize(ctx: VoiceContext, course: Course, scripts: Scripts) {
  const { args, layer, run } = ctx;
  const scriptsDir = join(run.dir, "scripts");
  const audioDir = join(run.dir, "audio");
  const profile =
    layer.driver === "gateway" && !args.voice && !args.session && !args.replay
      ? elevenLabsProfile()
      : null;
  if (profile) {
    await elevenLabsVoice({
      layer,
      run,
      scripts,
      audioDir,
      language: args.language,
      shortClips: !!course.shortClips,
      profile,
    });
    return;
  }
  const { results, pins, voice } = await voiceScripts({
    language: args.language,
    courseFile: course.file,
    profile: args.voice ?? undefined,
    apiKey: env.CARTESIA_API_KEY,
    layer,
    record: run.record,
    concurrency: args.concurrency,
    scriptsDir,
    audioDir,
    wanted: [],
  });
  run.output.write("07-voice.json", { pins, provider: voice.provider, results });
  const failed = results.find((r) => r.status === "failed");
  if (failed || results.length !== scripts.cells.length)
    throw new Error(failed?.error ?? "voice: missing take");
}

export async function narrate(ctx: VoiceContext, course: Course, scripts: Scripts) {
  const { args, run } = ctx;
  run.step("voice");
  const scriptsDir = join(run.dir, "scripts");
  const audioDir = join(run.dir, "audio");
  const source = restoreTakes(scripts.cells, audioDir, args.takes, args.replay);
  if (!source) await synthesize(ctx, course, scripts);
  const takes = loadNarrations({ course, cells: scripts.cells, audioDir, scriptsDir });
  const recordDir = args.replay && !args.academic ? null : join(run.dir, "recordings", "audio");
  const index = await indexTakes(takes, audioDir, source, recordDir);
  if (source)
    run.output.write("07-voice.json", { provider: args.takes ? "supplied" : "recorded", ...index });
  run.include("audio");
  const lexicon = courseLexicon(course.file);
  return takes.map((n, i) => {
    const item = scripts.exchanges[i];
    if (item?.id !== n.cell.id) throw new Error(`voice: script order changed at ${n.cell.id}`);
    if (!item.exchange) return n;
    const practice = locatePractice(n, item.exchange, lexicon);
    if (args.style === "simple")
      return { ...n, practice: { ...practice, sourceIds: item.check.answer.sourceIds } };
    return { ...n, practice };
  });
}
