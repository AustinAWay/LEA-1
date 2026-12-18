import { spawn } from "node:child_process";
import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";
import { ffmpegPath } from "../../audio/process.ts";
import { inSpanish } from "../../language.ts";
import { FPS, FRAME_HEIGHT, FRAME_WIDTH } from "./frames.ts";
import { AUDIO_HZ } from "./track.ts";

interface Sources {
  readonly academic?: boolean;
  readonly audio: string;
  readonly captions: string;
  readonly metadata: string;
  readonly output: string;
}

export function ffmpegArguments(files: Sources) {
  const scale = files.academic ? 2 : 1;
  return [
    "-hide_banner",
    "-nostdin",
    "-loglevel",
    "error",
    "-filter_threads",
    "2",
    ...[
      "-f",
      "rawvideo",
      "-pix_fmt",
      "rgb24",
      "-s",
      `${FRAME_WIDTH * scale}x${FRAME_HEIGHT * scale}`,
      "-framerate",
      String(FPS),
      "-i",
      "pipe:0",
    ],
    ...["-f", "s16le", "-ar", String(AUDIO_HZ), "-ac", "1", "-i", files.audio],
    ...["-f", "webvtt", "-i", files.captions, "-f", "ffmetadata", "-i", files.metadata],
    ...["-map", "0:v", "-map", "1:a", "-map", "2:s", "-map_metadata", "3", "-map_chapters", "3"],
    ...[
      "-c:v",
      "libx264",
      "-pix_fmt",
      "yuv420p",
      "-preset",
      "veryfast",
      "-crf",
      "18",
      "-threads",
      "2",
    ],
    ...(files.academic ? ["-af", `loudnorm=I=-16:LRA=9:TP=-2.5,aresample=${AUDIO_HZ}`] : []),
    ...["-c:a", "aac", "-b:a", files.academic ? "192k" : "128k"],
    ...["-c:s", "mov_text", "-disposition:s:0", "default"],
    ...(inSpanish() ? ["-metadata:s:a:0", "language=spa", "-metadata:s:s:0", "language=spa"] : []),
    ...["-movflags", "+faststart", "-f", "mp4", files.output],
  ];
}

export async function encodeVideo(files: Sources, frames: AsyncIterable<Buffer>) {
  const child = spawn(ffmpegPath(), ffmpegArguments(files), { stdio: ["pipe", "ignore", "pipe"] });
  let detail = "";
  child.stderr.setEncoding("utf8").on("data", (part: string) => {
    detail = (detail + part).slice(-1500);
  });
  const closed = new Promise<void>((resolve, reject) => {
    child.on("error", reject);
    child.on("close", (code, signal) => {
      if (code === 0) resolve();
      else reject(new Error(`encodeVideo: ffmpeg exited with ${code ?? signal} ${detail.trim()}`));
    });
  });
  const input = pipeline(Readable.from(frames, { highWaterMark: 1 }), child.stdin);
  try {
    await Promise.all([closed, input]);
  } catch (error) {
    child.kill();
    const [result] = await Promise.allSettled([closed, input]);
    if (result.status === "rejected" && (error as NodeJS.ErrnoException).code === "EPIPE")
      throw result.reason;
    throw error;
  }
}
