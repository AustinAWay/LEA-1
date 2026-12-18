import { describe, expect, it } from "vitest";
import type { LexiconEntry } from "../display/pronunciation.ts";
import type { CourseVoice } from "./course-voice.ts";
import { speechForTake, takeFingerprint } from "./take-fingerprint.ts";
import type { VoiceProfile } from "./voice-profile.ts";

const profile: VoiceProfile = {
  provider: "cartesia",
  voiceId: "v1",
  modelId: "sonic-3.6",
  language: "en",
  emotion: "",
  pronunciationDictId: null,
};

const entry = (text: string, say: string, form: LexiconEntry["form"] = "soundsLike") => ({
  text,
  say,
  form,
  source: "owner" as const,
  caseSensitive: false,
});

const voiceOf = (
  lexicon: readonly LexiconEntry[],
  change: Partial<CourseVoice> = {},
): CourseVoice => ({
  profile,
  lexicon,
  inline: false,
  pins: { modelId: profile.modelId, pronunciationDictId: null, lexiconHash: null },
  ...change,
});

const display = "Learn SQL and the Voyager joins.";
const used = [entry("SQL", "S Q L", "spell"), entry("Voyager", "voy-uh-jer")];
const unused = entry("Zebra", "zee-bruh");
const base = takeFingerprint(voiceOf([...used, unused]), display);

describe("takeFingerprint", () => {
  it("is the same for the same voice and text", () => {
    expect(takeFingerprint(voiceOf([...used, unused]), display)).toBe(base);
  });

  it("never reuses an English take for a Spanish reading on the same voice", () => {
    const english = voiceOf([]);
    const spanish = voiceOf([], { profile: { ...profile, language: "es" } });
    const script = "En 2026.";
    const key = takeFingerprint(spanish, script);
    expect(speechForTake(english, script, key)).toBeNull();
    expect(speechForTake(spanish, script, key)?.sent).toBe("En dos mil veintiséis.");
  });

  it("changes when a lexicon entry the text uses changes", () => {
    const [sql, voyager] = used;
    if (sql === undefined || voyager === undefined) throw new Error("fixture");
    expect(
      takeFingerprint(voiceOf([sql, { ...voyager, say: "voy-ij-er" }, unused]), display),
    ).not.toBe(base);
    expect(
      takeFingerprint(voiceOf([{ ...sql, say: "sequel" }, voyager, unused]), display),
    ).not.toBe(base);
    expect(
      takeFingerprint(voiceOf([{ ...sql, caseSensitive: true }, voyager, unused]), display),
    ).not.toBe(base);
  });

  it("stays the same when an entry the text never uses changes", () => {
    expect(takeFingerprint(voiceOf([...used, { ...unused, say: "zeb-ruh" }]), display)).toBe(base);
    expect(takeFingerprint(voiceOf(used), display)).toBe(base);
  });

  it("changes with the voice, the model, the dictionary, inline pronunciations and the text", () => {
    const lexicon = [...used, unused];
    const changed = [
      voiceOf(lexicon, { profile: { ...profile, voiceId: "v2" } }),
      voiceOf(lexicon, { profile: { ...profile, modelId: "sonic-4" } }),
      voiceOf(lexicon, { profile: { ...profile, pronunciationDictId: "dict-1" } }),
      voiceOf(lexicon, { inline: true }),
    ].map((voice) => takeFingerprint(voice, display));
    changed.push(takeFingerprint(voiceOf(lexicon), `${display} More.`));
    expect(new Set([base, ...changed]).size).toBe(changed.length + 1);
  });
});

describe("speechForTake", () => {
  it("sends the normalized text with inline pronunciations only for a matching plan", () => {
    const voice = voiceOf(used, { inline: true });
    const text = "In 1492 Voyager sailed.";
    const fingerprint = takeFingerprint(voice, text);
    expect(speechForTake(voice, text, fingerprint)).toEqual({
      spoken: "In fourteen ninety-two Voyager sailed.",
      sent: "In fourteen ninety-two voy-uh-jer sailed.",
      spans: [{ displayStart: 3, displayEnd: 7, spokenStart: 3, spokenEnd: 22 }],
    });
    expect(speechForTake(voice, text, base)).toBeNull();
    expect(speechForTake(voiceOf(used), text, fingerprint)).toBeNull();
  });

  it("holds stale inputs before validation but still rejects an unpronounceable current script", () => {
    const voice = voiceOf([]);
    const text = "A new SQL plan.";
    expect(speechForTake(voice, text, base)).toBeNull();
    expect(() => speechForTake(voice, text, takeFingerprint(voice, text))).toThrow(
      /no spoken form/,
    );
  });
});
