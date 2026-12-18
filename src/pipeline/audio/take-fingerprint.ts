import { createHash } from "node:crypto";
import type { SpokenText } from "../display/normalize.ts";
import { lexiconDigest } from "../display/pronunciation.ts";
import { type CourseVoice, normalizeForVoice, voiceText } from "./course-voice.ts";
import { voiceLanguageKey } from "./voice-profile.ts";

function fingerprint(voice: CourseVoice, { display, spoken }: SpokenText): string {
  return createHash("sha256")
    .update(voiceLanguageKey(voice.profile))
    .update(
      JSON.stringify([
        voice.profile.provider,
        voice.profile.modelId,
        voice.profile.voiceId,
        voice.profile.pronunciationDictId ?? null,
        display,
        voice.inline,
        lexiconDigest(voice.lexicon, spoken, display),
      ]),
    )
    .digest("hex");
}

export function takeFingerprint(voice: CourseVoice, display: string): string {
  return fingerprint(voice, normalizeForVoice(display, voice));
}

export function speechForTake(voice: CourseVoice, display: string, expected: string) {
  const normalized = normalizeForVoice(display, voice);
  if (fingerprint(voice, normalized) !== expected) return null;
  return voiceText(normalized, voice);
}
