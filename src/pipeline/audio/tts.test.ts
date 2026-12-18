import { existsSync, mkdirSync, mkdtempSync, readdirSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import type { CartesiaTake } from "./cartesia.ts";
import { listScripts, removeOrphanTakes, type VoiceDeps, voiceAll, voiceScript } from "./tts.ts";
import { readWordsFile } from "./words-file.ts";

const voice = {
  provider: "cartesia" as const,
  voiceId: "v",
  modelId: "m",
  language: "en",
  emotion: "",
};

function goodTake(words: string[]): CartesiaTake {
  return {
    pcm: new Uint8Array(44100 * 2 * 3),
    words,
    starts: words.map((_, i) => i * 0.4),
    ends: words.map((_, i) => i * 0.4 + 0.3),
    durationSec: 3,
  };
}

function setup(scripts: Record<string, string>) {
  const dir = mkdtempSync(join(tmpdir(), "tts-"));
  const scriptsDir = join(dir, "scripts");
  const audioDir = join(dir, "audio");
  mkdirSync(scriptsDir);
  mkdirSync(audioDir);
  for (const [name, text] of Object.entries(scripts)) writeFileSync(join(scriptsDir, name), text);
  return { scriptsDir, audioDir };
}

function fakeDeps(takes: Array<CartesiaTake | Error>): VoiceDeps & { calls: number } {
  const deps = {
    calls: 0,
    spoken: (display: string) => display,
    entriesFor: () => "",
    synthesize: async () => {
      const next = takes[Math.min(deps.calls, takes.length - 1)];
      deps.calls += 1;
      if (!next || next instanceof Error) throw next ?? new Error("none");
      return next;
    },
    encodeMp3: async () => new Uint8Array([1, 2, 3]),
  };
  return deps;
}

describe("voiceScript", () => {
  it("retries a mismatched take, then writes mp3 and word times", async () => {
    const { scriptsDir, audioDir } = setup({ "001-a.txt": "Hello there world.\n" });
    const deps = fakeDeps([
      goodTake(["Hello", "their", "world."]),
      goodTake(["Hello", "there", "world."]),
    ]);
    const result = await voiceScript(join(scriptsDir, "001-a.txt"), audioDir, voice, deps);
    expect(result).toMatchObject({ name: "001-a", status: "made", duration: 3 });
    const words = readWordsFile(join(audioDir, "001-a.words.json"));
    expect(words).toMatchObject({ id: "001-a", attempts: 2, provider: "cartesia", duration: 3 });
    expect(words.words.map((w) => w.w)).toEqual(["Hello", "there", "world."]);
    expect(existsSync(join(audioDir, "001-a.mp3"))).toBe(true);
  });

  it("keeps an unchanged script without calling the provider", async () => {
    const { scriptsDir, audioDir } = setup({ "001-a.txt": "Hi you." });
    const first = fakeDeps([goodTake(["Hi", "you."])]);
    await voiceScript(join(scriptsDir, "001-a.txt"), audioDir, voice, first);
    const second = fakeDeps([goodTake(["Hi", "you."])]);
    const result = await voiceScript(join(scriptsDir, "001-a.txt"), audioDir, voice, second);
    expect(result.status).toBe("kept");
    expect(second.calls).toBe(0);
    const changed = await voiceScript(
      join(scriptsDir, "001-a.txt"),
      audioDir,
      { ...voice, emotion: "calm" },
      second,
    );
    expect(changed.status).toBe("made");
  });

  it("requires the same driver to reuse a saved take", async () => {
    const { scriptsDir, audioDir } = setup({ "001-a.txt": "Hi you." });
    const path = join(scriptsDir, "001-a.txt");
    const deps = fakeDeps([goodTake(["Hi", "you."])]);
    for (const driver of ["recorded", "subscription-dev", "gateway"] as const) {
      const result = await voiceScript(path, audioDir, voice, { ...deps, driver });
      expect(result.status).toBe("made");
      expect(readWordsFile(join(audioDir, "001-a.words.json")).driver).toBe(driver);
    }
    expect(deps.calls).toBe(3);
  });

  it("separates takes in two languages even for identical voice ids and transcripts", async () => {
    const { scriptsDir, audioDir } = setup({ "001-a.txt": "No." });
    const path = join(scriptsDir, "001-a.txt");
    const deps = fakeDeps([goodTake(["No."])]);
    const spanish = { ...voice, language: "es" };
    expect((await voiceScript(path, audioDir, voice, deps)).status).toBe("made");
    expect((await voiceScript(path, audioDir, spanish, deps)).status).toBe("made");
    expect((await voiceScript(path, audioDir, spanish, deps)).status).toBe("kept");
    expect(readWordsFile(join(audioDir, "001-a.words.json")).language).toBe("es");
    expect((await voiceScript(path, audioDir, voice, deps)).status).toBe("made");
    expect(readWordsFile(join(audioDir, "001-a.words.json"))).not.toHaveProperty("language");
  });

  it("fails after four bad takes with the last reason", async () => {
    const { scriptsDir, audioDir } = setup({ "001-a.txt": "Hi you." });
    const deps = fakeDeps([goodTake(["Hi"])]);
    const result = await voiceScript(join(scriptsDir, "001-a.txt"), audioDir, voice, deps);
    expect(deps.calls).toBe(4);
    expect(result.status).toBe("failed");
    expect(result.error).toMatch(/FAILED 001-a: token mismatch at word 1/);
  });
});

describe("voiceAll", () => {
  it("propagates transport errors without requesting another take", async () => {
    const { scriptsDir, audioDir } = setup({ "001-a.txt": "One two." });
    const error = new Error("401");
    const deps = fakeDeps([error]);
    await expect(voiceAll(scriptsDir, audioDir, [], 1, voice, deps)).rejects.toBe(error);
    expect(deps.calls).toBe(1);
  });
  it("voices the selected numbered scripts and removes takes of deleted scripts", async () => {
    const { scriptsDir, audioDir } = setup({
      "001-a.txt": "One two.",
      "002-b.txt": "Three four.",
      "notes.txt": "skip me",
    });
    writeFileSync(join(audioDir, "009-old.mp3"), "x");
    writeFileSync(join(audioDir, "009-old.words.json"), "{}");
    writeFileSync(join(audioDir, "keep.txt"), "x");
    const deps: VoiceDeps = {
      spoken: (display) => display,
      entriesFor: () => "",
      synthesize: async (text) => goodTake(text.split(" ")),
      encodeMp3: async () => new Uint8Array([0]),
    };
    const results = await voiceAll(scriptsDir, audioDir, [], 2, voice, deps);
    expect(results.map((r) => `${r.name}:${r.status}`)).toEqual(["001-a:made", "002-b:made"]);
    expect(readdirSync(audioDir).sort()).toEqual([
      "001-a.mp3",
      "001-a.words.json",
      "002-b.mp3",
      "002-b.words.json",
      "keep.txt",
    ]);
    expect(removeOrphanTakes(scriptsDir, audioDir)).toEqual([]);
    expect(listScripts(scriptsDir, ["b"]).map((p) => p.slice(-9))).toEqual(["002-b.txt"]);
  });
});
