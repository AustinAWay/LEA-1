import { sha256 } from "../run/inputs-hash.ts";
import { ProviderError } from "../tools/provider-error.ts";

const AUDIO = "audio_base64";
const NORMALIZATION = "apply_text_normalization";
const MODEL_ID = "model_id";
const LANGUAGE_CODE = "language_code";
const SETTINGS = "voice_settings";
const SIMILARITY = "similarity_boost";
const BOOST = "use_speaker_boost";
const CHARACTERS_AT_NORMAL_PACE = 415;
export const ELEVENLABS_MODEL = "eleven_multilingual_v2";
const DEFAULT_VOICE = { en: "hpp4J3VqNfWAUOO0d1Us", es: "gOupLcAkjEnguROwi4oS" };

interface TakeRequest {
  text: string;
  digest: string;
  language: "en" | "es";
  shortClips: boolean;
  voice?: string | undefined;
}

export function checkVoiceBudget(lines: readonly TakeRequest[], limit?: string) {
  const count = lines.reduce((total, line) => {
    if (!line.text.trim() || sha256(line.text) !== line.digest)
      throw new Error("voice: expected the exact screened text");
    return total + line.text.length;
  }, 0);
  if (limit !== undefined && (!/^\d+$/u.test(limit) || !Number.isSafeInteger(Number(limit))))
    throw new Error("maxCharacters must be a nonnegative integer");
  if (limit !== undefined && count > Number(limit))
    throw new Error(`voice: ${count} characters exceed maxCharacters (${limit})`);
  return count;
}

export async function recordSpeech(
  line: TakeRequest,
  key: string,
  send: (voice: string, init: RequestInit) => Promise<Response>,
) {
  checkVoiceBudget([line]);
  const voice = line.voice ?? DEFAULT_VOICE[line.language];
  if (!/^[a-zA-Z0-9]{10,64}$/u.test(voice)) throw new Error("Invalid voiceId");
  const speed = line.shortClips
    ? Math.min(
        1.18,
        Math.max(1.03, Math.round((100 * line.text.length) / CHARACTERS_AT_NORMAL_PACE) / 100),
      )
    : 1;
  const settings = {
    stability: 0.53,
    [SIMILARITY]: 0.8,
    speed,
    style: 0,
    [BOOST]: true,
  };
  const response = await send(voice, {
    signal: AbortSignal.timeout(120_000),
    headers: { "xi-api-key": key, "Content-Type": "application/json", accept: "application/json" },
    body: JSON.stringify({
      text: line.text,
      [MODEL_ID]: ELEVENLABS_MODEL,
      [LANGUAGE_CODE]: line.language,
      [SETTINGS]: settings,
      [NORMALIZATION]: "off",
    }),
  });
  if (!response.ok) throw new ProviderError("ElevenLabs", response.status, "Narration failed");
  const payload: unknown = await response.json().catch(() => null);
  if (!payload || typeof payload !== "object" || !(AUDIO in payload) || !("alignment" in payload))
    throw new Error("ElevenLabs did not return timestamped audio");
  const raw = response.headers.get("character-cost");
  const credits = raw && /^\d+(?:\.\d+)?$/u.test(raw) ? Number(raw) : null;
  return {
    model: ELEVENLABS_MODEL,
    voice,
    settings,
    credits,
    textSha256: line.digest,
    [AUDIO]: payload[AUDIO],
    alignment: payload.alignment,
  };
}
