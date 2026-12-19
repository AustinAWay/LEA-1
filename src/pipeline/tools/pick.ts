import { synthesize } from "../audio/cartesia.ts";
import { kokoroVoice, kokoroVoiceDeps } from "../audio/kokoro-voice.ts";
import { systemVoice, systemVoiceDeps } from "../audio/system-voice.ts";
import type { VoiceProfile } from "../audio/voice-profile.ts";
import { transcribe } from "../audio/whisper.ts";
import { standInVoice } from "../model/stand-ins/voice.ts";
import type { ModelDriverName } from "../model/types.ts";
import type { Synthesize, Transcribe } from "./services.ts";

function liveKey(driver: ModelDriverName, setting: string, key: string | undefined): string {
  if (driver !== "gateway") {
    throw new Error(
      `pick: MODEL_DRIVER=${driver} has no live ${setting}; this service is a stand-in or not built for it`,
    );
  }
  if (key === undefined) throw new Error(`pick: MODEL_DRIVER=gateway needs ${setting}`);
  return key;
}

export function pickVoice(
  driver: ModelDriverName,
  voice: VoiceProfile,
  apiKey: string | undefined,
): Synthesize {
  if (voice.provider === "system") {
    const deps = systemVoiceDeps(standInVoice);
    return (text) => systemVoice(text, voice, deps);
  }
  if (voice.provider === "kokoro") {
    const deps = kokoroVoiceDeps();
    return (text) => kokoroVoice(text, voice, deps);
  }
  if (driver === "subscription-dev" || driver === "recorded") return standInVoice;
  const key = liveKey(driver, "CARTESIA_API_KEY", apiKey);
  return (text) => synthesize(text, voice, key);
}

export function pickSpeech(driver: ModelDriverName, apiKey: string | undefined): Transcribe {
  if (driver === "subscription-dev" || driver === "recorded") {
    throw new Error(
      `pickSpeech: MODEL_DRIVER=${driver} has no speech-to-text stand-in; the spot check runs at the final pass, and audio ships on the word-match gate until then`,
    );
  }
  const key = liveKey(driver, "OPENAI_API_KEY", apiKey);
  return (audioPath) => transcribe(audioPath, key);
}
