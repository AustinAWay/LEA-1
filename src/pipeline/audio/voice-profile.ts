import { join } from "node:path";
import type { ContentLanguage } from "../language.ts";
import type { EnvVars } from "../run/env.ts";
import { readJsonFile } from "../run/json-file.ts";

export interface VoiceProfile {
  provider: "cartesia" | "local";
  voiceId: string;
  modelId: string;
  language: string;
  emotion: string;
  pronunciationDictId?: string | null;
}

export function voiceLanguage(profile: VoiceProfile): ContentLanguage {
  return /^es(?:-|$)/i.test(profile.language) ? "es" : "en";
}

export function voiceLanguageKey(profile: VoiceProfile): string {
  return profile.language === "en" ? "" : `${profile.language}\0`;
}

const DEFAULT_VOICE_PROFILE = import.meta.dirname
  ? join(import.meta.dirname, "../../../data/cartesia-voice.json")
  : join(process.cwd(), "data/cartesia-voice.json");

export function asVoiceProfile(value: unknown, source: string): VoiceProfile {
  const v = value as Partial<VoiceProfile> | null;
  if (
    typeof v !== "object" ||
    v === null ||
    v.provider !== "cartesia" ||
    typeof v.voiceId !== "string" ||
    typeof v.modelId !== "string"
  ) {
    throw new Error(`asVoiceProfile: ${source} is not a Cartesia voice profile`);
  }
  return {
    provider: "cartesia",
    voiceId: v.voiceId,
    modelId: v.modelId,
    language: typeof v.language === "string" ? v.language : "en",
    emotion: typeof v.emotion === "string" ? v.emotion : "",
  };
}

export function loadVoiceProfile(
  path: string | undefined = undefined,
  env: EnvVars = process.env,
): VoiceProfile {
  const file = path ?? DEFAULT_VOICE_PROFILE;
  const profile = asVoiceProfile(readJsonFile(file), file);
  const preferred = path === undefined ? env.CARTESIA_VOICE_ID?.trim() : undefined;
  return {
    ...profile,
    voiceId: preferred || profile.voiceId,
    modelId: env.CARTESIA_MODEL?.trim() || profile.modelId,
    emotion: env.CARTESIA_EMOTION?.trim() || profile.emotion,
  };
}
