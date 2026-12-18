import { createHash } from "node:crypto";
import {
  createReadStream,
  mkdirSync,
  mkdtempSync,
  renameSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { dirname, join, resolve } from "node:path";
import sharp from "sharp";
import { type ContentLanguage, inSpanish, withContentLanguage } from "../../language.ts";
import { writeFileAtomic, writeJsonAtomic } from "../../run/json-file.ts";
import { chaptersText, ffMetadata } from "../segments.ts";
import { loadArtwork } from "./academic.ts";
import { academicPainter } from "./academic-render.ts";
import { webVtt } from "./captions.ts";
import { encodeVideo } from "./encode.ts";
import { checkFrameWorkers, FPS, rasterize, videoFrames } from "./frames.ts";
import { renderScene } from "./scene.ts";
import type { MotionPlan } from "./storyboard.ts";
import { frameAt } from "./timeline.ts";
import { voiceTrack } from "./track.ts";

interface RenderOptions {
  readonly language?: ContentLanguage;
  readonly audioDir: string;
  readonly title: string;
  readonly outPath: string;
  readonly concurrency: number;
}

export async function fileDigest(path: string) {
  const hash = createHash("sha256");
  for await (const chunk of createReadStream(path)) hash.update(chunk);
  return hash.digest("hex");
}

function proofFrame(start: number, end: number, target: number, count: number) {
  const first = Math.ceil(start * FPS);
  const last = Math.min(count, Math.ceil(end * FPS)) - 1;
  if (first > last) throw new Error("proof: no frame in this interval");
  return Math.max(first, Math.min(last, Math.round(target * FPS)));
}

export async function renderProofs(plan: MotionPlan, dir: string) {
  const shots = plan.timeline.clips;
  const artwork = await loadArtwork(
    join(dirname(dir), "artwork"),
    shots.map((clip) => clip.scene),
  );
  const index = [];
  for (const [i, shot] of shots.entries()) {
    const { start, end, speechEnd, reveal, changeAt } = shot;
    const count = plan.report.frames;
    const transition = reveal ?? changeAt;
    const points = [];
    if (transition !== undefined && Math.ceil(transition * FPS) > Math.ceil(start * FPS))
      points.push(proofFrame(start, transition, start + (transition - start) * 0.75, count));
    const visible = transition ?? start;
    points.push(
      proofFrame(
        visible,
        end,
        visible + (speechEnd - visible) * (transition === undefined ? 0.92 : 0.8),
        count,
      ),
    );
    for (const [j, frame] of points.entries()) {
      const time = frame / FPS;
      const { clip, progress, context } = frameAt(shots, time);
      const name = `${String(i + 1).padStart(4, "0")}-${j + 1}-${clip.scene.kind}.png`;
      const svg = renderScene(clip.scene, progress, { ...context, artwork });
      writeFileAtomic(join(dir, name), await sharp(Buffer.from(svg)).png().toBuffer());
      index.push({ name, cell: clip.cell, frame, time, sources: clip.sources });
    }
  }
  writeJsonAtomic(join(dir, "proofs.json"), index);
  return index;
}

async function build(plan: MotionPlan, options: RenderOptions, dir: string) {
  const { narrations, board, timeline, report } = plan;
  const { audioDir, concurrency, title } = options;
  const audio = join(dir, "mix.pcm");
  const captions = join(dir, "film.vtt");
  const metadata = join(dir, "meta.txt");
  const output = join(dir, "film.mp4");
  const artwork = await loadArtwork(
    join(dirname(dir), "artwork"),
    timeline.clips.map((clip) => clip.scene),
  );
  const academic = artwork.size > 0 || timeline.clips.some((c) => c.scene.kind === "diagram");
  writeFileSync(captions, webVtt(narrations, timeline));
  writeFileSync(metadata, ffMetadata(title, timeline.chapters));
  await voiceTrack({ path: audio, audioDir, narrations, timeline, concurrency });
  await encodeVideo(
    { audio, captions, metadata, output, academic },
    videoFrames(
      timeline,
      concurrency,
      artwork.size ? academicPainter(artwork) : renderScene,
      (svg) => rasterize(svg, academic ? 2 : 1),
    ),
  );
  const files = [".mp4", ".vtt", ".chapters.txt", ".timeline.json", ".storyboard.json"];
  writeFileSync(join(dir, "film.chapters.txt"), chaptersText(timeline.chapters));
  writeJsonAtomic(join(dir, "film.timeline.json"), timeline);
  writeJsonAtomic(join(dir, "film.storyboard.json"), board);
  const hashes = await Promise.all(
    files.map(async (suffix) => [suffix, await fileDigest(join(dir, `film${suffix}`))]),
  );
  const manifest = {
    format: "motion-film-v1",
    ...(inSpanish() && { language: "es" }),
    title,
    ...report,
    sha256: Object.fromEntries(hashes),
  };
  writeJsonAtomic(join(dir, "film.manifest.json"), manifest);
  return { manifest, files: [...files, ".manifest.json"] };
}

export async function renderMotion(plan: MotionPlan, options: RenderOptions) {
  const target = resolve(options.outPath);
  if (!target.endsWith(".mp4")) throw new Error("renderMotion: choose an .mp4 output file");
  const { concurrency } = options;
  checkFrameWorkers(concurrency, "renderMotion");
  mkdirSync(dirname(target), { recursive: true });
  const dir = mkdtempSync(join(dirname(target), ".render-"));
  try {
    const render = () => build(plan, options, dir);
    const { manifest, files } = await (options.language
      ? withContentLanguage(options.language, render)
      : render());
    for (const suffix of files)
      renameSync(join(dir, `film${suffix}`), `${target.slice(0, -4)}${suffix}`);
    return manifest;
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}
