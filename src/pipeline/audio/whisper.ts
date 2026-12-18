import { readFileSync } from "node:fs";
import { providerUrl } from "../../../legal/hosts.ts";
import { inSpanish } from "../language.ts";
import { SERVICE_MODELS, vendorModelId } from "../models.ts";
import { providerErrorFrom } from "../tools/provider-error.ts";
import type { Transcript } from "../tools/services.ts";
import type { FetchLike } from "./cartesia.ts";
import type { HeardWord } from "./spotcheck.ts";

export async function transcribe(
  audioPath: string,
  apiKey: string,
  fetchImpl: FetchLike = fetch,
  signal: AbortSignal = AbortSignal.timeout(300_000),
): Promise<Transcript> {
  const form = new FormData();
  form.append("model", vendorModelId(SERVICE_MODELS.narrationCheck.model));
  form.append("language", inSpanish() ? "es" : "en");
  form.append("response_format", "verbose_json");
  form.append("timestamp_granularities[]", "word");
  form.append("file", new Blob([readFileSync(audioPath)], { type: "audio/mpeg" }), "a.mp3");
  const response = await fetchImpl(providerUrl("openai", "/v1/audio/transcriptions"), {
    redirect: "error",
    method: "POST",
    headers: { Authorization: `Bearer ${apiKey}` },
    body: form,
    signal,
  });
  if (!response.ok) throw await providerErrorFrom("transcribe: Whisper", response);
  const body = JSON.parse(await response.text()) as { words?: unknown; duration?: unknown };
  if (!Array.isArray(body.words)) throw new Error("transcribe: response has no word timestamps");
  const words: HeardWord[] = body.words.map(
    (w: { word?: unknown; start?: unknown; end?: unknown }) => ({
      word: String(w.word ?? ""),
      start: Number(w.start ?? 0),
      end: Number(w.end ?? 0),
    }),
  );
  const durationSec = typeof body.duration === "number" ? body.duration : (words.at(-1)?.end ?? 0);
  return { words, durationSec };
}
