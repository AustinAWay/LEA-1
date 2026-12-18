import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { readWordsFile } from "../audio/words-file.ts";
import { inSpanish } from "../language.ts";
import { writeFileAtomic, writeJsonAtomic } from "../run/json-file.ts";
import { runPool } from "../run/pool.ts";
import type { ScriptCell } from "../run/scripts/script-cell.ts";
import { BACKGROUND, drawtextFilters, FRAME_SIZE, type VideoStyle } from "./drawtext.ts";
import {
  chaptersText,
  ffMetadata,
  planSegments,
  type Segment,
  transcriptMarkdown,
  unitChapters,
} from "./segments.ts";

type FfmpegRunner = (args: readonly string[]) => Promise<unknown>;

interface MakeVideoArgs {
  cells: readonly ScriptCell[];
  audioDir: string;
  scriptsDir: string;
  outPath: string;
  title: string;
  style: VideoStyle;
  concurrency: number;
  ffmpeg: FfmpegRunner;
}

interface MakeVideoResult {
  segments: Segment[];
  minutes: number;
  chapters: number;
}

const stemOf = (path: string): string => path.replace(/\.[^./]+$/, "");

function padTake(timed: ReturnType<typeof planSegments>[number], mp3: string, wav: string) {
  const filter = `adelay=${Math.trunc(timed.leadSec * 1000)}:all=1,apad=pad_dur=${timed.pauseSec}`;
  return ["-y", "-i", mp3, "-af", filter, "-ar", "44100", "-ac", "1", wav];
}

export async function makeVideo(args: MakeVideoArgs): Promise<MakeVideoResult> {
  const timed = planSegments(
    args.cells,
    (stem) => readWordsFile(join(args.audioDir, `${stem}.words.json`)).duration,
  );
  const segments = timed.map((t) => t.segment);
  const total = segments.at(-1)?.end ?? 0;
  mkdirSync(dirname(args.outPath), { recursive: true });
  const tmp = mkdtempSync(join(tmpdir(), "narration-video-"));
  try {
    const wavs = timed.map((_, i) => join(tmp, `${String(i).padStart(3, "0")}.wav`));
    await runPool(timed, args.concurrency, async (t, i) => {
      await args.ffmpeg(padTake(t, join(args.audioDir, `${t.stem}.mp3`), wavs[i] ?? ""));
    });
    writeFileSync(join(tmp, "list.txt"), wavs.map((w) => `file '${w}'\n`).join(""));
    const audio = join(tmp, "all.wav");
    await args.ffmpeg([
      "-y",
      "-f",
      "concat",
      "-safe",
      "0",
      "-i",
      join(tmp, "list.txt"),
      "-c",
      "copy",
      audio,
    ]);
    const writeText = (name: string, text: string) => {
      const path = join(tmp, `${name}.txt`);
      writeFileSync(path, text);
      return path;
    };
    writeFileSync(join(tmp, "vf.txt"), drawtextFilters(segments, args.style, writeText));
    const units = unitChapters(segments);
    writeFileSync(join(tmp, "meta.txt"), ffMetadata(args.title, units));
    await args.ffmpeg([
      "-y",
      "-f",
      "lavfi",
      "-i",
      `color=c=${BACKGROUND}:s=${FRAME_SIZE}:r=2:d=${total.toFixed(2)}`,
      "-i",
      audio,
      "-i",
      join(tmp, "meta.txt"),
      "-filter_script:v",
      join(tmp, "vf.txt"),
      ...["-map", "0:v", "-map", "1:a", "-map_metadata", "2", "-map_chapters", "2"],
      ...["-c:v", "libx264", "-preset", "veryfast", "-tune", "stillimage", "-crf", "28"],
      ...["-pix_fmt", "yuv420p", "-c:a", "aac", "-b:a", "128k", "-shortest"],
      ...(inSpanish() ? ["-metadata:s:a:0", "language=spa"] : []),
      ...["-movflags", "+faststart", args.outPath],
    ]);
    const base = stemOf(args.outPath);
    writeFileAtomic(`${base}.chapters.txt`, chaptersText(units));
    writeJsonAtomic(`${base}.segments.json`, segments);
    const byN = new Map(args.cells.map((c) => [c.n, c.stem]));
    const scriptOf = (n: number) =>
      readFileSync(join(args.scriptsDir, `${byN.get(n) ?? ""}.txt`), "utf8");
    writeFileAtomic(`${base}.transcript.md`, transcriptMarkdown(args.title, segments, scriptOf));
    return { segments, minutes: total / 60, chapters: units.length };
  } finally {
    rmSync(tmp, { recursive: true, force: true });
  }
}
