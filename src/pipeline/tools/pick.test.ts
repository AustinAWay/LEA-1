import { describe, expect, it } from "vitest";
import type { VoiceProfile } from "../audio/voice-profile.ts";
import { loadSpeaker } from "../model/stand-ins/espeak.ts";
import { standInVoice } from "../model/stand-ins/voice.ts";
import { pickSpeech, pickVoice } from "./pick.ts";

const voice: VoiceProfile = {
  provider: "cartesia",
  voiceId: "v1",
  modelId: "sonic-3.6",
  language: "en",
  emotion: "",
};

describe("pickVoice", () => {
  it.each(["subscription-dev", "recorded"] as const)("uses the stand-in voice on %s", (d) => {
    expect(pickVoice(d, voice, "sk-ignored")).toBe(standInVoice);
  });

  it("uses independent Spanish and English speakers with timings from the selected voice", async () => {
    const script = "¿Cuánto suman dos y tres? ¡Cinco! El niño habló español.";
    const speaker = await loadSpeaker();
    expect(speaker.setVoice("es-419")).toBe(0);
    speaker.setRate(155);
    const starts: number[] = [];
    speaker.synthesize(
      script,
      () => undefined,
      (_, seconds) => starts.push(seconds),
    );
    const [english, spanish] = await Promise.all([
      pickVoice("recorded", voice, undefined)(script),
      pickVoice("recorded", { ...voice, language: "es" }, undefined)(script),
    ]);
    expect(english.starts).not.toEqual(starts);
    expect(spanish.starts).toEqual(starts);
    expect(spanish.words).toEqual(script.split(" "));
    expect(spanish.pcm.some((v) => v !== 0)).toBe(true);
    for (const [i, end] of spanish.ends.entries()) {
      expect(end).toBeGreaterThan(spanish.starts[i] ?? 0);
      expect(end).toBeLessThanOrEqual(spanish.starts[i + 1] ?? spanish.durationSec);
    }
  }, 30_000);

  it("needs CARTESIA_API_KEY on the gateway and refuses byo", () => {
    expect(() => pickVoice("gateway", voice, undefined)).toThrow(/CARTESIA_API_KEY/);
    expect(typeof pickVoice("gateway", voice, "key")).toBe("function");
    expect(() => pickVoice("byo", voice, "key")).toThrow(/MODEL_DRIVER=byo/);
  });
});

describe("pickSpeech", () => {
  it.each(["subscription-dev", "recorded"] as const)("has no stand-in on %s", (d) => {
    expect(() => pickSpeech(d, "sk-ignored")).toThrow(/no speech-to-text stand-in/);
  });

  it("needs OPENAI_API_KEY on the gateway", () => {
    expect(() => pickSpeech("gateway", undefined)).toThrow(/OPENAI_API_KEY/);
    expect(typeof pickSpeech("gateway", "key")).toBe("function");
  });
});
