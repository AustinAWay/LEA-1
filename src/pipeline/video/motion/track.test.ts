import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { withContentLanguage } from "../../language.ts";
import { ffMetadata } from "../segments.ts";
import { ffmpegArguments } from "./encode.ts";
import { board, take } from "./fixtures.test-support.ts";
import { assembleTimeline } from "./timeline.ts";
import { byteOffset, voiceTrack } from "./track.ts";

const folders: string[] = [];
afterEach(() => {
  for (const folder of folders.splice(0)) rmSync(folder, { recursive: true, force: true });
});

function setup() {
  const dir = mkdtempSync(join(tmpdir(), "mix-"));
  folders.push(dir);
  const narrations = [take(), take("next", 1.25)];
  const timeline = assembleTimeline(narrations, board(["first", "next"]));
  return { narrations, timeline, path: join(dir, "output.pcm"), audioDir: dir, concurrency: 2 };
}

describe("voiceTrack", () => {
  it("places concurrent takes at exact positions with silence and no accumulated encoder drift", async () => {
    const input = setup();
    await voiceTrack(input, async (path, duration) => {
      if (path.endsWith("first.mp3")) return Buffer.alloc(byteOffset(duration + 0.05), 1);
      return Buffer.alloc(byteOffset(duration - 0.05), 2);
    });
    const data = readFileSync(input.path);
    expect(data.byteLength).toBe(byteOffset(input.timeline.duration));
    const sample = (s: number) => data[byteOffset(s)];
    expect([sample(0), sample(0.999), sample(1), sample(4.49), sample(4.5)]).toEqual([
      0, 0, 1, 1, 0,
    ]);
    expect([sample(5.29), sample(5.3), sample(9.6), sample(9.64), sample(11)]).toEqual([
      0, 2, 2, 0, 0,
    ]);
    await expect(voiceTrack(input)).rejects.toThrow(/EEXIST/);
  });
  it.each([0, 1, 0.1, 4, 120])(
    "refuses a take with %i seconds for a different script",
    async (seconds) => {
      await expect(
        voiceTrack(setup(), async () => Buffer.alloc(byteOffset(seconds))),
      ).rejects.toThrow(/timings/);
    },
  );
});

it("marks Spanish audio and subtitles and leaves the default encoding unchanged", () => {
  const files = { audio: "audio", captions: "cc", metadata: "text", output: "movie.mp4" };
  const args = withContentLanguage("es", () => ffmpegArguments(files));
  for (const flag of ["-metadata:s:a:0", "-metadata:s:s:0"]) {
    expect(args[args.indexOf(flag) + 1]).toBe("language=spa");
  }
  expect(ffmpegArguments(files)).not.toContain("language=spa");
});

it("keeps chapter-like text and filenames literal", () => {
  const metadata = ffMetadata("A #=;\\B\n[CHAPTER]\nSTART=0", [
    { unit: 1, title: "T\r\n[X]\nZ=2", start: 0, end: 1.23 },
  ]);
  expect(metadata).toContain("title=A \\#\\=\\;\\\\B [CHAPTER] START\\=0\n[CHAPTER]\nTIMEBASE");
  expect(metadata).toContain("title=Unit 1: T [X] Z\\=2\n");
  const filename = "/tmp/video output ' #.mp4";
  const args = ffmpegArguments({
    audio: "audio",
    captions: "cc",
    metadata: "text",
    output: filename,
  });
  expect(args.at(-1)).toBe(filename);
  expect(args).toContain("pipe:0");
  expect(args).toContain("mov_text");
});
