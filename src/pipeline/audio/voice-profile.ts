import { join } from "node:path";
import type { EnvVars } from "../run/env.ts";
import { readJsonFile } from "../run/json-file.ts";

export interface VoiceProfile {
  provider: "cartesia" | "local" | "system" | "kokoro";
  voiceId: string;
  modelId: string;
  language: string;
  emotion: string;
  pronunciationDictId?: string | null;
}

/** A voice that runs on this computer for free, outside the metered provider layer. */
export const isComputerVoice = (voice: Pick<VoiceProfile, "provider">) =>
  voice.provider === "system" || voice.provider === "kokoro";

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
