import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { basename, join, resolve } from "node:path";
import type { EnvVars } from "../run/env.ts";
import { type CartesiaTake, SAMPLE_RATE } from "./cartesia.ts";
import { takeFromOnsets } from "./onsets.ts";
import { runProcess } from "./process.ts";
import { estimateOnsets, inTempDir, type RunCommand, wavSamples } from "./system-voice.ts";
import { scriptTokens } from "./take-check.ts";
import type { VoiceProfile } from "./voice-profile.ts";

export const KOKORO_DEFAULT_VOICE = "af_heart";
export const KOKORO_MODEL_FILE = "kokoro-v1.0.onnx";
export const KOKORO_VOICES_FILE = "voices-v1.0.bin";
export const KOKORO_DOWNLOADS =
  "https://github.com/thewh1teagle/kokoro-onnx/releases/tag/model-files-v1.0";

export interface KokoroSetup {
  python: string;
  model: string;
  voices: string;
  speed: number;
}

/** Where Kokoro lives on this computer. Nothing is installed with LAE; see docs/pipeline. */
export function kokoroSetup(
  env: EnvVars = process.env,
  platform: NodeJS.Platform = process.platform,
  cwd: string = process.cwd(),
): KokoroSetup {
  const dir = resolve(cwd, env.KOKORO_DIR?.trim() || ".storage/kokoro");
  const speed = Number(env.KOKORO_SPEED?.trim() || "1");
  return {
    python: env.KOKORO_PYTHON?.trim() || (platform === "win32" ? "python" : "python3"),
    model: resolve(dir, env.KOKORO_MODEL?.trim() || KOKORO_MODEL_FILE),
    voices: resolve(dir, env.KOKORO_VOICES?.trim() || KOKORO_VOICES_FILE),
    speed: Number.isFinite(speed) && speed > 0 ? speed : 1,
  };
}

export function kokoroVoiceProfile(env: EnvVars = process.env): VoiceProfile {
  return {
    provider: "kokoro",
    modelId: basename(kokoroSetup(env).model).replace(/\.onnx$/, ""),
    voiceId: env.KOKORO_VOICE?.trim() || KOKORO_DEFAULT_VOICE,
    language: "en",
    emotion: "",
  };
}

// Speaks one sentence per line with kokoro-onnx and writes a 44.1 kHz 16-bit mono WAV. For each
// sentence it prints where the sentence starts and, when the model reports phoneme durations,
// where each word starts, in seconds. Kokoro itself is the user's own Python install.
export const KOKORO_SCRIPT = String.raw`import sys, wave
try:
    import numpy as np
    from kokoro_onnx import Kokoro
except ImportError:
    sys.exit("Kokoro is not installed for this Python. Run: pip install kokoro-onnx")
text_path, wav_path, model, voices, voice, speed, rate = sys.argv[1:8]
rate = int(rate)
lang = "en-gb" if voice[:1] == "b" else "en-us"
kokoro = Kokoro(model, voices)
NOT_SPOKEN = set(" .,;:!?\"'()[]-\u2014\u2013\u201c\u201d\u2018\u2019\u2026")

def word_onsets(timings, count):
    onsets, gap = [], True
    for t in timings:
        if t.phoneme == " ":
            gap = True
        elif t.phoneme not in NOT_SPOKEN and gap:
            onsets.append(t.start)
            gap = False
    return onsets if len(onsets) == count else []

def speak(line):
    if hasattr(kokoro, "create_timed"):
        return kokoro.create_timed(line, voice=voice, speed=float(speed), lang=lang)
    audio, sr = kokoro.create(line, voice=voice, speed=float(speed), lang=lang)
    return audio, sr, []

gap = np.zeros(int(0.25 * rate), dtype=np.float32)
parts, rows, at = [], [], 0
for line in open(text_path, encoding="utf-8").read().splitlines():
    if not line.strip():
        continue
    audio, sr, timings = speak(line)
    audio = np.asarray(audio, dtype=np.float32)
    n = int(round(len(audio) * rate / sr))
    audio = np.interp(np.arange(n) * sr / rate, np.arange(len(audio)), audio).astype(np.float32)
    if parts:
        parts.append(gap)
        at += len(gap)
    start = at / rate
    words = [start + s for s in word_onsets(timings or [], len(line.split()))]
    rows.append(" ".join(repr(s) for s in [start, *words]))
    parts.append(audio)
    at += len(audio)
pcm = (np.clip(np.concatenate(parts), -1, 1) * 32767).astype("<i2")
with wave.open(wav_path, "wb") as out:
    out.setnchannels(1)
    out.setsampwidth(2)
    out.setframerate(rate)
    out.writeframes(pcm.tobytes())
print("\n".join(rows))
`;

/** Splits the script's words into sentences, so Kokoro reports where each one starts. */
export function sentences(words: readonly string[]): string[][] {
  const out: string[][] = [];
  let current: string[] = [];
  for (const word of words) {
    current.push(word);
    if (/[.!?]["')\]\u201d\u2019]*$/.test(word)) {
      out.push(current);
      current = [];
    }
  }
  if (current.length) out.push(current);
  return out;
}

export interface SentenceMarks {
  /** Where the sentence starts, in seconds. */
  start: number;
  /** Where each word starts, when the model reported phoneme durations. */
  words: number[];
}

export function parseSentenceMarks(output: string): SentenceMarks[] {
  return output
    .split(/\r?\n/)
    .filter((line) => line.trim())
    .map((line) => {
      const [start = Number.NaN, ...words] = line.trim().split(/\s+/).map(Number);
      return { start, words };
    });
}

/** Uses Kokoro's word marks where it gave them, else spreads words over the sentence's audio. */
export function kokoroOnsets(
  groups: readonly (readonly string[])[],
  marks: readonly SentenceMarks[],
  pcm: Int16Array,
): number[] {
  return groups.flatMap((words, i) => {
    const mark = marks[i];
    if (mark && mark.words.length === words.length) return mark.words;
    const from = Math.floor((mark?.start ?? 0) * SAMPLE_RATE);
    const next = marks[i + 1]?.start;
    const to = next === undefined ? pcm.length : Math.floor(next * SAMPLE_RATE);
    const offset = from / SAMPLE_RATE;
    return estimateOnsets(words, pcm.subarray(from, to)).map((s) => s + offset);
  });
}

export interface KokoroVoiceDeps {
  setup: KokoroSetup;
  run: RunCommand;
  exists: (path: string) => boolean;
  readFile: (path: string) => Uint8Array;
}

function missingFiles(deps: KokoroVoiceDeps) {
  const missing = [deps.setup.model, deps.setup.voices].filter((path) => !deps.exists(path));
  if (missing.length === 0) return;
  throw new Error(
    `kokoroVoice: missing ${missing.join(" and ")}. Download ${KOKORO_MODEL_FILE} and ` +
      `${KOKORO_VOICES_FILE} from ${KOKORO_DOWNLOADS}, or set KOKORO_DIR.`,
  );
}

export async function kokoroVoice(
  text: string,
  voice: VoiceProfile,
  deps: KokoroVoiceDeps,
): Promise<CartesiaTake> {
  const words = scriptTokens(text);
  if (words.length === 0) throw new Error("kokoroVoice: nothing to say");
  missingFiles(deps);
  const groups = sentences(words);
  return inTempDir(async (dir) => {
    const script = join(dir, "speak.py");
    const textPath = join(dir, "script.txt");
    const wavPath = join(dir, "take.wav");
    writeFileSync(script, KOKORO_SCRIPT, "utf8");
    writeFileSync(textPath, groups.map((group) => group.join(" ")).join("\n"), "utf8");
    const { python, model, voices, speed } = deps.setup;
    const output = await deps.run(python, [
      ...[script, textPath, wavPath, model, voices, voice.voiceId],
      ...[String(speed), String(SAMPLE_RATE)],
    ]);
    const marks = parseSentenceMarks(output.toString("utf8"));
    const numbers = marks.flatMap((mark) => [mark.start, ...mark.words]);
    if (marks.length !== groups.length || !numbers.every(Number.isFinite))
      throw new Error("kokoroVoice: Kokoro did not report where each sentence starts");
    const pcm = wavSamples(deps.readFile(wavPath));
    return takeFromOnsets(words, kokoroOnsets(groups, marks, pcm), pcm);
  });
}

export const kokoroVoiceDeps = (setup: KokoroSetup = kokoroSetup()): KokoroVoiceDeps => ({
  setup,
  run: (command, args) => runProcess(command, args),
  exists: existsSync,
  readFile: (path) => readFileSync(path),
});
