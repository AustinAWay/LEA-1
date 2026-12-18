import { type CartesiaTake, SAMPLE_RATE } from "../../audio/cartesia.ts";
import { scriptTokens, spreadOnsets } from "../../audio/take-check.ts";
import { type VoiceProfile, voiceLanguage } from "../../audio/voice-profile.ts";
import type { ContentLanguage } from "../../language.ts";
import { loadSpeaker } from "./espeak.ts";
import { LOCAL_VOICE_IDS } from "./stand-in-piece.ts";

export function localVoice(language: ContentLanguage): VoiceProfile {
  return {
    provider: "local",
    modelId: "espeak-ng-0.3.5",
    voiceId: LOCAL_VOICE_IDS[language],
    language,
    emotion: "",
  };
}

export const LOCAL_VOICE = localVoice("en");

async function loadVoice(language: ContentLanguage) {
  const voice = await loadSpeaker();
  const id = LOCAL_VOICE_IDS[language];
  if (voice.setVoice(id) !== 0) throw new Error(`standInVoice: no voice for ${id}`);
  voice.setRate(155);
  return voice;
}

const loaded: Partial<Record<ContentLanguage, ReturnType<typeof loadVoice>>> = {};

function wordAtCharacter(text: string): number[] {
  let word = -1;
  let afterSpace = true;
  return Array.from(text, (character) => {
    const space = /\s/.test(character);
    if (afterSpace && !space) word++;
    afterSpace = space;
    return word;
  });
}

function speechEnd(samples: Int16Array, start: number, limit: number) {
  const first = Math.floor(start * SAMPLE_RATE);
  let frame = Math.floor(limit * SAMPLE_RATE);
  while (frame > first && samples[frame - 1] === 0) frame--;
  return frame > first ? frame / SAMPLE_RATE : limit;
}

export async function standInVoice(text: string, profile = LOCAL_VOICE): Promise<CartesiaTake> {
  const words = scriptTokens(text);
  if (words.length === 0) throw new Error("standInVoice: nothing to say");
  const language = voiceLanguage(profile);
  loaded[language] ??= loadVoice(language);
  const voice = await loaded[language];
  const scale = SAMPLE_RATE / voice.sampleRate();
  const wordAt = wordAtCharacter(text);
  const onsets: number[] = [];
  const chunks: Int16Array[] = [];
  let frames = 0;
  voice.synthesize(
    text,
    (samples) => {
      const pcm = new Int16Array(Math.round(samples.length * scale));
      for (let i = 0; i < pcm.length; i++) pcm[i] = samples[Math.floor(i / scale)] ?? 0;
      chunks.push(pcm);
      frames += pcm.length;
    },
    (character, seconds) => {
      const word = wordAt[character];
      if (word !== undefined && word >= 0) onsets[word] ??= seconds;
    },
  );
  if (!onsets.length) throw new Error("standInVoice: no word timings");
  const pcm = new Int16Array(frames);
  let offset = 0;
  for (const chunk of chunks) {
    pcm.set(chunk, offset);
    offset += chunk.length;
  }
  const durationSec = frames / SAMPLE_RATE;
  let previous = 0;
  const raw = words.map((_, i) => {
    previous = onsets[i] ?? previous;
    return previous;
  });
  const { starts } = spreadOnsets(raw, [...raw.slice(1), durationSec], words);
  const ends = starts.map((start, i) => speechEnd(pcm, start, starts[i + 1] ?? durationSec));
  return {
    words,
    starts,
    ends,
    durationSec,
    pcm: new Uint8Array(pcm.buffer),
  };
}
