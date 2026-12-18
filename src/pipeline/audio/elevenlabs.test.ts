import { describe, expect, it, vi } from "vitest";
import { sha256 } from "../run/inputs-hash.ts";
import { checkVoiceBudget, recordSpeech } from "./elevenlabs.ts";

const body = "Un átomo tiene un núcleo.";
const line = { text: body, digest: sha256(body), language: "es", shortClips: true } as const;
const AUDIO = "audio_base64";
const wire = { [AUDIO]: "dGVzdA==", alignment: { characters: [...body] } };
const LIMIT = String(body.length * 2);

describe("ElevenLabs narration", () => {
  it("checks the whole batch and the screened text before spending credits", async () => {
    expect(checkVoiceBudget([line, line], LIMIT)).toBe(Number(LIMIT));
    for (const limit of ["0", "1.2", "one", "-1", String(Number.MAX_SAFE_INTEGER + 1)])
      expect(() => checkVoiceBudget([line], limit)).toThrow(/maxCharacters/);
    expect(() => checkVoiceBudget([line, line], String(body.length))).toThrow(/exceed/);
    const send = vi.fn();
    await expect(recordSpeech({ ...line, text: "New script" }, "private", send)).rejects.toThrow(
      /screened/,
    );
    await expect(
      recordSpeech({ ...line, voice: "../other/endpoint" }, "private", send),
    ).rejects.toThrow(/voiceId/);
    expect(send).not.toHaveBeenCalled();
  });

  it("sends the approved language and text only to the configured voice and binds its word timing", async () => {
    const send = vi.fn(async (_voice: string, _init: RequestInit) =>
      Response.json({ ...wire, internal: "ignored" }, { headers: { "character-cost": "12.5" } }),
    );
    const result = await recordSpeech({ ...line, voice: "aBC123456789" }, "test-secret", send);
    expect(send).toHaveBeenCalledTimes(1);
    const firstCall = send.mock.calls[0];
    if (!firstCall) throw new Error("Missing provider call");
    const [voice, req] = firstCall;
    expect(voice).toBe("aBC123456789");
    expect(new Headers(req.headers).get("xi-api-key")).toBe("test-secret");
    const payload = JSON.parse(String(req.body));
    expect(payload.text).toBe(body);
    expect(payload.language_code).toBe("es");
    expect(payload.voice_settings.speed).toBeGreaterThanOrEqual(1);
    expect(payload.apply_text_normalization).toBe("off");
    expect(result).toMatchObject({
      ...wire,
      credits: 12.5,
      textSha256: line.digest,
      model: "eleven_multilingual_v2",
    });
    expect(JSON.stringify(result)).not.toMatch(/test-secret|ignored/);
  });

  it("uses the Spanish demo voice for Spanish and keeps the English speaker for English", async () => {
    const send = vi.fn(async () => Response.json(wire));
    await recordSpeech(line, "private", send);
    await recordSpeech({ ...line, language: "en" }, "private", send);
    expect(send).toHaveBeenNthCalledWith(1, "gOupLcAkjEnguROwi4oS", expect.anything());
    expect(send).toHaveBeenNthCalledWith(2, "hpp4J3VqNfWAUOO0d1Us", expect.anything());
  });

  it("reports a sanitized failure for invalid responses without retrying", async () => {
    const send = vi.fn(async () => new Response("sensitive response", { status: 429 }));
    await expect(recordSpeech(line, "private", send)).rejects.toMatchObject({
      status: 429,
      message: "ElevenLabs returned 429: Narration failed",
    });
    expect(send).toHaveBeenCalledTimes(1);
    await expect(recordSpeech(line, "private", async () => Response.json({}))).rejects.toThrow(
      /timestamped/,
    );
  });

  it("keeps normal pace on continuous takes and bounds short clip speed", async () => {
    const send = async () => Response.json(wire);
    const text = "abc ".repeat(145);
    const result = await recordSpeech({ ...line, text, digest: sha256(text) }, "private", send);
    expect(result.settings.speed).toBe(1.18);
    const continuous = await recordSpeech({ ...line, shortClips: false }, "private", send);
    expect(continuous.settings.speed).toBe(1);
    expect(continuous.credits).toBeNull();
  });
});
