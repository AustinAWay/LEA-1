import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { EnvVars } from "../run/env.ts";
import { type CartesiaTake, SAMPLE_RATE } from "./cartesia.ts";
import { takeFromOnsets } from "./onsets.ts";
import { runProcess } from "./process.ts";
import { scriptTokens } from "./take-check.ts";
import type { VoiceProfile } from "./voice-profile.ts";

export const SYSTEM_DEFAULT_VOICE = "default";

export function systemVoiceProfile(
  env: EnvVars = process.env,
  platform: NodeJS.Platform = process.platform,
): VoiceProfile {
  return {
    provider: "system",
    modelId: `system-${platform}`,
    voiceId: env.SYSTEM_VOICE?.trim() || SYSTEM_DEFAULT_VOICE,
    language: "en",
    emotion: "",
  };
}

// Windows: System.Speech writes a 44.1 kHz mono WAV and reports where each word starts.
// The C# helper runs inside Windows PowerShell, so no package or account is needed.
export const WINDOWS_SCRIPT = String.raw`param([string]$TextPath, [string]$WavPath, [string]$Voice)
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Speech
Add-Type -ReferencedAssemblies System.Speech -TypeDefinition @'
using System;
using System.Collections.Generic;
using System.Globalization;
using System.Speech.AudioFormat;
using System.Speech.Synthesis;
public static class LaeSpeaker {
  public static string Speak(string text, string voice, string wav) {
    var marks = new List<string>();
    using (var synth = new SpeechSynthesizer()) {
      if (!String.IsNullOrEmpty(voice) && voice != "default") synth.SelectVoice(voice);
      synth.SetOutputToWaveFile(wav, new SpeechAudioFormatInfo(44100, AudioBitsPerSample.Sixteen, AudioChannel.Mono));
      synth.SpeakProgress += (sender, e) => {
        lock (marks) marks.Add(e.CharacterPosition.ToString(CultureInfo.InvariantCulture) + "," + e.AudioPosition.TotalSeconds.ToString("R", CultureInfo.InvariantCulture));
      };
      synth.Speak(text);
      synth.SetOutputToNull();
    }
    lock (marks) return String.Join("\n", marks.ToArray());
  }
}
'@
$text = [System.IO.File]::ReadAllText($TextPath, [System.Text.Encoding]::UTF8)
[Console]::Out.Write([LaeSpeaker]::Speak($text, $Voice, $WavPath))
`;

export type RunCommand = (command: string, args: readonly string[]) => Promise<Buffer>;

export interface SystemVoiceDeps {
  platform: NodeJS.Platform;
  run: RunCommand;
  readFile: (path: string) => Uint8Array;
  fallback: (text: string) => Promise<CartesiaTake>;
}

interface WavFormat {
  channels: number;
  rate: number;
  bits: number;
}

function resample(mono: Int16Array, rate: number): Int16Array {
  if (rate === SAMPLE_RATE) return mono;
  const scale = SAMPLE_RATE / rate;
  const out = new Int16Array(Math.round(mono.length * scale));
  for (let i = 0; i < out.length; i++) out[i] = mono[Math.floor(i / scale)] ?? 0;
  return out;
}

function pcmChunk(view: DataView, start: number, end: number, format: WavFormat): Int16Array {
  const { bits, channels, rate } = format;
  if (bits !== 16 || channels < 1 || rate <= 0)
    throw new Error(`systemVoice: expected 16-bit PCM, got ${bits}-bit ${channels} channel`);
  const frames = Math.floor((end - start) / (2 * channels));
  const mono = new Int16Array(frames);
  for (let i = 0; i < frames; i++) mono[i] = view.getInt16(start + i * 2 * channels, true);
  return resample(mono, rate);
}

/** Reads 16-bit PCM from a WAV file, keeps the first channel and resamples it to SAMPLE_RATE. */
export function wavSamples(bytes: Uint8Array): Int16Array {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const tag = (at: number) => String.fromCharCode(...bytes.subarray(at, at + 4));
  if (bytes.byteLength < 12 || tag(0) !== "RIFF" || tag(8) !== "WAVE")
    throw new Error("systemVoice: the voice did not write a WAV file");
  const format: WavFormat = { channels: 0, rate: 0, bits: 0 };
  for (let at = 12; at + 8 <= bytes.byteLength; ) {
    const id = tag(at);
    const size = view.getUint32(at + 4, true);
    const body = at + 8;
    if (id === "data") return pcmChunk(view, body, Math.min(body + size, bytes.byteLength), format);
    if (id === "fmt ") {
      format.channels = view.getUint16(body + 2, true);
      format.rate = view.getUint32(body + 4, true);
      format.bits = view.getUint16(body + 14, true);
    }
    at = body + size + (size % 2);
  }
  throw new Error("systemVoice: the WAV file has no audio");
}

/** Maps each UTF-16 position in the text to the index of the word that holds it. */
export function wordAtPosition(text: string): number[] {
  let word = -1;
  let afterSpace = true;
  const at: number[] = [];
  for (let i = 0; i < text.length; i++) {
    const space = /\s/.test(text.charAt(i));
    if (afterSpace && !space) word++;
    afterSpace = space;
    at.push(space ? -1 : word);
  }
  return at;
}

export function parseMarks(text: string, output: string): (number | undefined)[] {
  const wordAt = wordAtPosition(text);
  const onsets: (number | undefined)[] = [];
  for (const line of output.split(/\r?\n/)) {
    const [position, seconds] = line.split(",").map(Number);
    if (position === undefined || seconds === undefined) continue;
    if (!Number.isFinite(position) || !Number.isFinite(seconds)) continue;
    const word = wordAt[position];
    if (word !== undefined && word >= 0) onsets[word] ??= seconds;
  }
  return onsets;
}

// System.Speech reports AudioPosition as if the audio were 16 kHz 16-bit mono (32,000 bytes a
// second), whatever format it writes. Measured on Windows with David and Zira at 22.05 and
// 44.1 kHz: rescaling by the real byte rate puts each mark within 30 ms of the word's sound.
const SAPI_REPORTED_BYTES_PER_SECOND = 32_000;
const WAV_BYTES_PER_SECOND = SAMPLE_RATE * 2;

/** Converts SAPI's word marks to seconds of the written audio, and keeps them inside the take. */
export function windowsOnsets(
  reported: readonly (number | undefined)[],
  durationSec: number,
): (number | undefined)[] {
  const scaled = reported.map((s) =>
    s === undefined ? s : (s * SAPI_REPORTED_BYTES_PER_SECOND) / WAV_BYTES_PER_SECOND,
  );
  const last = Math.max(0, ...scaled.filter((s) => s !== undefined));
  if (last < durationSec) return scaled;
  // A voice that reports differently would push words past the end; spread them over the take.
  const fit = (durationSec * 0.9) / last;
  return scaled.map((s) => (s === undefined ? s : s * fit));
}

const QUIET = 300;

/** Spreads word onsets over the voiced part of a take by word length, for voices without timings. */
export function estimateOnsets(words: readonly string[], pcm: Int16Array): number[] {
  let first = 0;
  while (first < pcm.length && Math.abs(pcm[first] ?? 0) < QUIET) first++;
  let last = pcm.length;
  while (last > first && Math.abs(pcm[last - 1] ?? 0) < QUIET) last--;
  const weights = words.map((w) => w.length + 1 + (/[.,;:!?]$/.test(w) ? 3 : 0));
  const total = weights.reduce((sum, n) => sum + n, 0) || 1;
  const span = (last - first) / SAMPLE_RATE;
  let acc = 0;
  return weights.map((weight) => {
    const onset = first / SAMPLE_RATE + (span * acc) / total;
    acc += weight;
    return onset;
  });
}

export async function inTempDir<T>(work: (dir: string) => Promise<T>): Promise<T> {
  const dir = mkdtempSync(join(tmpdir(), "lae-voice-"));
  try {
    return await work(dir);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

async function windowsTake(text: string, voice: VoiceProfile, deps: SystemVoiceDeps) {
  return inTempDir(async (dir) => {
    const script = join(dir, "speak.ps1");
    const textPath = join(dir, "script.txt");
    const wavPath = join(dir, "take.wav");
    writeFileSync(script, `\uFEFF${WINDOWS_SCRIPT}`, "utf8");
    writeFileSync(textPath, text, "utf8");
    const output = await deps.run("powershell.exe", [
      ...["-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-File", script],
      ...[textPath, wavPath, voice.voiceId],
    ]);
    const pcm = wavSamples(deps.readFile(wavPath));
    const reported = parseMarks(text, output.toString("utf8"));
    if (!reported.some((s) => s !== undefined)) throw new Error("systemVoice: no word timings");
    return { pcm, onsets: windowsOnsets(reported, pcm.length / SAMPLE_RATE) };
  });
}

async function macTake(text: string, voice: VoiceProfile, deps: SystemVoiceDeps) {
  return inTempDir(async (dir) => {
    const textPath = join(dir, "script.txt");
    const wavPath = join(dir, "take.wav");
    writeFileSync(textPath, text, "utf8");
    const chosen = voice.voiceId === SYSTEM_DEFAULT_VOICE ? [] : ["-v", voice.voiceId];
    await deps.run("say", [
      ...chosen,
      ...["-f", textPath, "-o", wavPath],
      ...["--file-format=WAVE", `--data-format=LEI16@${SAMPLE_RATE}`],
    ]);
    const pcm = wavSamples(deps.readFile(wavPath));
    return { pcm, onsets: estimateOnsets(scriptTokens(text), pcm) };
  });
}

export async function systemVoice(
  text: string,
  voice: VoiceProfile,
  deps: SystemVoiceDeps,
): Promise<CartesiaTake> {
  const words = scriptTokens(text);
  if (words.length === 0) throw new Error("systemVoice: nothing to say");
  if (deps.platform !== "win32" && deps.platform !== "darwin") return deps.fallback(text);
  const { pcm, onsets } =
    deps.platform === "win32"
      ? await windowsTake(text, voice, deps)
      : await macTake(text, voice, deps);
  return takeFromOnsets(words, onsets, pcm);
}

export const systemVoiceDeps = (
  fallback: (text: string) => Promise<CartesiaTake>,
): SystemVoiceDeps => ({
  platform: process.platform,
  run: (command, args) => runProcess(command, args),
  readFile: (path) => readFileSync(path),
  fallback,
});
