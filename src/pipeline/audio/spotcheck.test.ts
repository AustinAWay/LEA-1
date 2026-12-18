import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { withContentLanguage } from "../language.ts";
import type { FetchLike } from "./cartesia.ts";
import { compareHeard, median, spotcheckLine } from "./spotcheck.ts";
import { transcribe } from "./whisper.ts";

const script = ["The", "resting", "voltage", "is", "70", "millivolts."].map((w, i) => ({
  w,
  s: i * 0.5,
  e: i * 0.5 + 0.4,
}));

describe("compareHeard", () => {
  it("distinguishes different accented words in Spanish", () => {
    const script = [{ w: "¡Sí!", s: 0, e: 0.4 }];
    const heard = [{ word: "Sé", start: 0, end: 0.4 }];
    expect(compareHeard("01", script, heard).differences).toEqual([["sí", "sé"]]);
  });

  it("passes when Whisper hears the script in order at the page's times", () => {
    const heard = script.map((w) => ({ word: w.w, start: w.s + 0.02, end: w.e }));
    const row = compareHeard("001-x", script, heard);
    expect(row).toMatchObject({ words: 6, heard_match: 1, median_onset_diff_s: 0.02, ok: true });
    expect(row.differences).toEqual([]);
  });

  it("lists number-format differences and fails below 93% heard", () => {
    const heard = [
      { word: "The", start: 0, end: 0.4 },
      { word: "resting", start: 0.5, end: 0.9 },
      { word: "voltage", start: 1, end: 1.4 },
      { word: "is", start: 1.5, end: 1.9 },
      { word: "seventy", start: 2, end: 2.4 },
      { word: "millivolts", start: 2.5, end: 2.9 },
    ];
    const row = compareHeard("002-y", script, heard);
    expect(row.heard_match).toBe(0.833);
    expect(row.differences).toEqual([["70", "seventy"]]);
    expect(row.ok).toBe(false);
    expect(spotcheckLine(row)).toMatch(/^FAIL 002-y 83\.3% of words heard/);
  });

  it("fails on a large median drift and counts outliers", () => {
    const heard = script.map((w, i) => ({ word: w.w, start: w.s + (i === 0 ? 1 : 0.1), end: w.e }));
    const row = compareHeard("003-z", script, heard);
    expect(row.median_onset_diff_s).toBe(0.1);
    expect(row.onsets_over_350ms_off).toBe(1);
    expect(row.ok).toBe(false);
  });

  it("fails when nothing is heard", () => {
    expect(compareHeard("004", script, []).ok).toBe(false);
  });
});

describe("median", () => {
  it("averages the middle pair like statistics.median", () => {
    expect(median([3, 1, 2])).toBe(2);
    expect(median([4, 1, 2, 3])).toBe(2.5);
    expect(median([])).toBeNaN();
  });
});

describe("transcribe", () => {
  it.each(["en", "es"] as const)(
    "posts the audio for %s and returns word timings",
    async (language) => {
      const dir = mkdtempSync(join(tmpdir(), "whisper-"));
      const mp3 = join(dir, "a.mp3");
      writeFileSync(mp3, "ID3");
      let form: FormData | null = null;
      const fakeFetch: FetchLike = async (url, init) => {
        expect(url).toBe("https://api.openai.com/v1/audio/transcriptions");
        expect(init.redirect).toBe("error");
        expect(new Headers(init.headers).get("Authorization")).toBe("Bearer key");
        form = init.body as FormData;
        return new Response(JSON.stringify({ words: [{ word: "Hi", start: 0.1, end: 0.3 }] }));
      };
      expect(
        (await withContentLanguage(language, () => transcribe(mp3, "key", fakeFetch))).words,
      ).toEqual([{ word: "Hi", start: 0.1, end: 0.3 }]);
      const sent = form as FormData | null;
      expect(sent?.get("language")).toBe(language);
      expect(sent?.get("timestamp_granularities[]")).toBe("word");
      expect(sent?.get("model")).toBe("whisper-1");
    },
  );

  it("throws on an HTTP error", async () => {
    const dir = mkdtempSync(join(tmpdir(), "whisper-"));
    writeFileSync(join(dir, "a.mp3"), "x");
    const bad: FetchLike = async () => new Response("quota", { status: 429 });
    await expect(transcribe(join(dir, "a.mp3"), "key", bad)).rejects.toThrow(/429: quota/);
  });

  it.each([
    ["the reply's duration", { words: [{ word: "Hi", start: 0.1, end: 0.3 }], duration: 9 }, 9],
    ["the final speech timestamp", { words: [{ word: "a" }, { start: 1, end: 2.5 }] }, 2.5],
    ["zero for a reply with no words", { words: [] }, 0],
  ])("takes the length of the audio from %s", async (_case, reply, durationSec) => {
    const dir = mkdtempSync(join(tmpdir(), "whisper-"));
    writeFileSync(join(dir, "a.mp3"), "x");
    const answer: FetchLike = async () => new Response(JSON.stringify(reply));
    const heard = await transcribe(join(dir, "a.mp3"), "key", answer);
    expect(heard.durationSec).toBe(durationSec);
    expect(heard.words.every((word) => typeof word.word === "string")).toBe(true);
  });

  it("fills a missing word, start or end, and refuses a reply with no word timestamps", async () => {
    const dir = mkdtempSync(join(tmpdir(), "whisper-"));
    writeFileSync(join(dir, "a.mp3"), "x");
    const partial: FetchLike = async () =>
      new Response(JSON.stringify({ words: [{ word: "a" }, { start: 1, end: 2.5 }] }));
    expect((await transcribe(join(dir, "a.mp3"), "key", partial)).words).toEqual([
      { word: "a", start: 0, end: 0 },
      { word: "", start: 1, end: 2.5 },
    ]);
    const textOnly: FetchLike = async () => new Response(JSON.stringify({ text: "Hi" }));
    await expect(transcribe(join(dir, "a.mp3"), "key", textOnly)).rejects.toThrow(
      "transcribe: response has no word timestamps",
    );
  });
});
