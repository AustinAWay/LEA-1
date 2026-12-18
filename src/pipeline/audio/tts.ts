import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { basename, join } from "node:path";
import type { ModelDriverName } from "../model/types.ts";
import { writeFileAtomic } from "../run/json-file.ts";
import { mapPool } from "../run/pool.ts";
import { NUMBERED_SCRIPT } from "../run/scripts/write-scripts.ts";
import { type CartesiaTake, SAMPLE_RATE } from "./cartesia.ts";
import { runFfmpeg } from "./process.ts";
import { rejectTake, scriptTokens, spreadOnsets } from "./take-check.ts";
import { type VoiceProfile, voiceLanguageKey } from "./voice-profile.ts";
import {
  readWordsFile,
  round3,
  WORDS_SUFFIX,
  type WordsFile,
  writeWordsFile,
} from "./words-file.ts";

const MAX_ATTEMPTS = 4;

const MP3_ENCODE_ARGS = [
  ...["-f", "s16le", "-ar", String(SAMPLE_RATE), "-ac", "1", "-i", "-"],
  ...["-codec:a", "libmp3lame", "-b:a", "128k", "-f", "mp3", "-"],
];

export interface VoiceDeps {
  driver?: ModelDriverName;
  spoken: (display: string) => string;
  entriesFor: (spoken: string) => string;
  synthesize: (text: string) => Promise<CartesiaTake>;
  encodeMp3: (pcm: Uint8Array) => Promise<Uint8Array>;
}

type VoiceStatus = "kept" | "made" | "failed";

interface VoiceResult {
  name: string;
  status: VoiceStatus;
  duration: number;
  error: string | null;
}

const takeSha = (voice: VoiceProfile, text: string, entries: string): string =>
  createHash("sha1")
    .update(voiceLanguageKey(voice))
    .update(
      voice.modelId +
        voice.voiceId +
        voice.emotion +
        (voice.pronunciationDictId ?? "") +
        entries +
        text,
    )
    .digest("hex");

export const encodeMp3WithFfmpeg = (pcm: Uint8Array): Promise<Uint8Array> =>
  runFfmpeg(MP3_ENCODE_ARGS, pcm);

function keptDuration(
  wordsPath: string,
  mp3Path: string,
  sha: string,
  provider: string,
  driver: ModelDriverName,
): number | null {
  if (!existsSync(mp3Path)) return null;
  try {
    const file = readWordsFile(wordsPath);
    return file.sha === sha && file.provider === provider && file.driver === driver
      ? file.duration
      : null;
  } catch {
    return null;
  }
}

function buildWordsFile(
  name: string,
  sha: string,
  voice: VoiceProfile,
  take: CartesiaTake,
  tokens: readonly string[],
  attempts: number,
  driver: ModelDriverName,
): WordsFile {
  const timed = spreadOnsets(take.starts, take.ends, tokens);
  return {
    id: name,
    sha,
    model: voice.modelId,
    voice: voice.voiceId,
    ...(voice.language === "en" ? {} : { language: voice.language }),
    provider: voice.provider,
    driver,
    emotion: voice.emotion,
    duration: round3(take.durationSec),
    attempts,
    words: tokens.map((w, k) => ({
      w,
      s: round3(timed.starts[k] ?? 0),
      e: round3(timed.ends[k] ?? 0),
    })),
  };
}

export async function voiceScript(
  scriptPath: string,
  audioDir: string,
  voice: VoiceProfile,
  deps: VoiceDeps,
): Promise<VoiceResult> {
  const name = basename(scriptPath, ".txt");
  const text = deps.spoken(readFileSync(scriptPath, "utf8").trim());
  const sha = takeSha(voice, text, deps.entriesFor(text));
  const wordsPath = join(audioDir, `${name}${WORDS_SUFFIX}`);
  const mp3Path = join(audioDir, `${name}.mp3`);
  const driver = deps.driver ?? "gateway";
  const kept = keptDuration(wordsPath, mp3Path, sha, voice.provider, driver);
  if (kept !== null) return { name, status: "kept", duration: kept, error: null };
  const tokens = scriptTokens(text);
  let last = "";
  for (let attempt = 1; attempt <= MAX_ATTEMPTS; attempt += 1) {
    const take = await deps.synthesize(text);
    const rejected = rejectTake(take, tokens);
    if (rejected) {
      last = rejected;
      continue;
    }
    writeFileAtomic(mp3Path, await deps.encodeMp3(take.pcm));
    writeWordsFile(wordsPath, buildWordsFile(name, sha, voice, take, tokens, attempt, driver));
    return { name, status: "made", duration: take.durationSec, error: null };
  }
  return { name, status: "failed", duration: 0, error: `FAILED ${name}: ${last}` };
}

export function listScripts(scriptsDir: string, wanted: readonly string[]): string[] {
  return readdirSync(scriptsDir)
    .filter((file) => NUMBERED_SCRIPT.test(file))
    .sort()
    .filter((file) => wanted.length === 0 || wanted.some((w) => file.includes(w)))
    .map((file) => join(scriptsDir, file));
}

export function removeOrphanTakes(scriptsDir: string, audioDir: string): string[] {
  const live = new Set(listScripts(scriptsDir, []).map((path) => basename(path, ".txt")));
  const removed: string[] = [];
  for (const file of readdirSync(audioDir)) {
    const stem = file.endsWith(WORDS_SUFFIX)
      ? file.slice(0, -WORDS_SUFFIX.length)
      : file.endsWith(".mp3")
        ? file.slice(0, -4)
        : null;
    if (stem === null || live.has(stem)) continue;
    rmSync(join(audioDir, file));
    removed.push(file);
  }
  return removed;
}

export async function voiceAll(
  scriptsDir: string,
  audioDir: string,
  wanted: readonly string[],
  concurrency: number,
  voice: VoiceProfile,
  deps: VoiceDeps,
): Promise<VoiceResult[]> {
  mkdirSync(audioDir, { recursive: true });
  removeOrphanTakes(scriptsDir, audioDir);
  return mapPool(listScripts(scriptsDir, wanted), concurrency, (path) =>
    voiceScript(path, audioDir, voice, deps),
  );
}
