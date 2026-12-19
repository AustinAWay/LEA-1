import { describe, expect, it } from "vitest";
import { SAMPLE_RATE } from "./cartesia.ts";
import {
  type KokoroVoiceDeps,
  kokoroOnsets,
  kokoroSetup,
  kokoroVoice,
  kokoroVoiceProfile,
  parseSentenceMarks,
  sentences,
} from "./kokoro-voice.ts";
import { rejectTake, scriptTokens } from "./take-check.ts";

function wav(samples: Int16Array): Uint8Array {
  const bytes = new Uint8Array(44 + samples.length * 2);
  const view = new DataView(bytes.buffer);
  const text = (at: number, value: string) => {
    for (let i = 0; i < 4; i++) bytes[at + i] = value.charCodeAt(i);
  };
  text(0, "RIFF");
  text(8, "WAVE");
  text(12, "fmt ");
  view.setUint32(16, 16, true);
  view.setUint16(22, 1, true);
  view.setUint32(24, SAMPLE_RATE, true);
  view.setUint16(34, 16, true);
  text(36, "data");
  view.setUint32(40, samples.length * 2, true);
  samples.forEach((sample, i) => {
    view.setInt16(44 + i * 2, sample, true);
  });
  return bytes;
}

const env = (entries: Record<string, string>) => Object.fromEntries(Object.entries(entries));

const tone = (seconds: number) =>
  Int16Array.from({ length: Math.round(seconds * SAMPLE_RATE) }, (_, i) => (i % 2 ? 4000 : -4000));

describe("kokoroSetup", () => {
  it("looks for the model in .storage/kokoro and runs the platform's Python", () => {
    expect(kokoroSetup({}, "linux", "/p")).toEqual({
      python: "python3",
      model: "/p/.storage/kokoro/kokoro-v1.0.onnx",
      voices: "/p/.storage/kokoro/voices-v1.0.bin",
      speed: 1,
    });
    const chosen = env({
      ["KOKORO_DIR"]: "/m",
      ["KOKORO_MODEL"]: "kokoro-v1.0.int8.onnx",
      ["KOKORO_SPEED"]: "0.9",
    });
    expect(kokoroSetup(chosen, "win32", "/p")).toMatchObject({
      python: "python",
      model: "/m/kokoro-v1.0.int8.onnx",
      speed: 0.9,
    });
  });

  it("names the chosen voice and model", () => {
    expect(kokoroVoiceProfile(env({ ["KOKORO_VOICE"]: " am_michael " }))).toMatchObject({
      provider: "kokoro",
      voiceId: "am_michael",
      modelId: "kokoro-v1.0",
    });
    expect(kokoroVoiceProfile({}).voiceId).toBe("af_heart");
  });
});

describe("sentence timings", () => {
  it("splits the script at sentence ends", () => {
    expect(sentences(scriptTokens('Gold is soft. "Is it?" Yes! It rings'))).toEqual([
      ["Gold", "is", "soft."],
      ['"Is', 'it?"'],
      ["Yes!"],
      ["It", "rings"],
    ]);
  });

  it("spreads each sentence's words over its own audio", () => {
    const pcm = new Int16Array(SAMPLE_RATE * 3);
    pcm.set(tone(1), 0);
    pcm.set(tone(1), SAMPLE_RATE * 2);
    const marks = parseSentenceMarks("0\n2\n");
    const onsets = kokoroOnsets([["one", "two."], ["three."]], marks, pcm);
    expect(onsets[0]).toBeCloseTo(0, 2);
    expect(onsets[1]).toBeLessThan(1);
    expect(onsets[2]).toBeCloseTo(2, 2);
  });

  it("uses Kokoro's word marks when the model reports them", () => {
    const marks = parseSentenceMarks("0 0.1 0.4\r\n1.5 1.6 1.9 2.2\n");
    expect(marks[1]).toEqual({ start: 1.5, words: [1.6, 1.9, 2.2] });
    const pcm = new Int16Array(SAMPLE_RATE * 3);
    const onsets = kokoroOnsets(
      [
        ["one", "two."],
        ["three", "four", "five."],
      ],
      marks,
      pcm,
    );
    expect(onsets).toEqual([0.1, 0.4, 1.6, 1.9, 2.2]);
  });
});

describe("kokoroVoice", () => {
  const text = "The atom is gold. Check it!";
  const deps = (output: string, runs: string[][], exists = true): KokoroVoiceDeps => ({
    setup: kokoroSetup({}, "linux", "/p"),
    run: async (command, args) => {
      runs.push([command, ...args]);
      return Buffer.from(output);
    },
    exists: () => exists,
    readFile: () => wav(tone(2)),
  });

  it("speaks each sentence with the user's Kokoro install", async () => {
    const runs: string[][] = [];
    const take = await kokoroVoice(text, kokoroVoiceProfile({}), deps("0.0\n1.25\n", runs));
    expect(runs[0]?.[0]).toBe("python3");
    expect(runs[0]).toContain("af_heart");
    expect(runs[0]).toContain("/p/.storage/kokoro/kokoro-v1.0.onnx");
    expect(take.starts[4]).toBeCloseTo(1.25, 2);
    expect(take.durationSec).toBeCloseTo(2, 3);
    expect(rejectTake(take, scriptTokens(text))).toBeNull();
  });

  it("explains where to get missing model files", async () => {
    await expect(kokoroVoice(text, kokoroVoiceProfile({}), deps("", [], false))).rejects.toThrow(
      /Download kokoro-v1.0.onnx and voices-v1.0.bin from https/,
    );
  });

  it("fails when Kokoro reports no sentence starts", async () => {
    await expect(kokoroVoice(text, kokoroVoiceProfile({}), deps("", []))).rejects.toThrow(
      /sentence starts/,
    );
  });
});
