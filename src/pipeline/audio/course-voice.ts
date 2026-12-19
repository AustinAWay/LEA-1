import { createHash } from "node:crypto";
import type { CourseFile, CourseVoicePins } from "../course/types.ts";
import { type SpokenText, toSpoken } from "../display/normalize.ts";
import {
  courseLexicon,
  dictionaryItems,
  inlinePronunciations,
  type LexiconEntry,
} from "../display/pronunciation.ts";
import { isComputerVoice, type VoiceProfile } from "./voice-profile.ts";

export type CreateDictionary = (
  name: string,
  items: ReturnType<typeof dictionaryItems>,
) => Promise<string>;

export interface CourseVoice {
  readonly profile: VoiceProfile;
  readonly lexicon: readonly LexiconEntry[];
  readonly inline: boolean;
  readonly pins: CourseVoicePins;
}

const hashOf = (items: ReturnType<typeof dictionaryItems>): string =>
  createHash("sha256").update(JSON.stringify(items)).digest("hex").slice(0, 16);

async function dictionaryFor(
  course: CourseFile,
  items: ReturnType<typeof dictionaryItems>,
  createDictionary: CreateDictionary | null,
): Promise<{ id: string | null; inline: boolean }> {
  const pinned = course.voice;
  if (pinned?.pronunciationDictId && (items.length === 0 || pinned.lexiconHash === hashOf(items))) {
    return { id: pinned.pronunciationDictId, inline: false };
  }
  if (items.length === 0 || createDictionary === null)
    return { id: null, inline: items.length > 0 };
  try {
    return {
      id: await createDictionary(`${course.courseName} (${course.courseCode})`, items),
      inline: false,
    };
  } catch {
    return { id: null, inline: true };
  }
}

export async function courseVoice(
  course: CourseFile,
  base: VoiceProfile,
  createDictionary: CreateDictionary | null,
): Promise<CourseVoice> {
  const lexicon = courseLexicon(course);
  const items = dictionaryItems(lexicon);
  if (isComputerVoice(base)) {
    // A voice on this computer has no Cartesia model or dictionary, so it spells pronunciations inline.
    return {
      profile: { ...base, pronunciationDictId: null },
      lexicon,
      inline: items.length > 0,
      pins: { modelId: base.modelId, pronunciationDictId: null, lexiconHash: null },
    };
  }
  const modelId = course.voice?.modelId || base.modelId;
  const { id, inline } = await dictionaryFor(course, items, createDictionary);
  return {
    profile: { ...base, modelId, pronunciationDictId: id },
    lexicon,
    inline,
    pins: {
      modelId,
      pronunciationDictId: id,
      lexiconHash: id && items.length > 0 ? hashOf(items) : null,
    },
  };
}

export interface VoiceText {
  readonly spoken: string;
  readonly spans: SpokenText["spans"];
  readonly sent: string;
}

export function voiceText(display: string | SpokenText, voice: CourseVoice): VoiceText {
  const result = typeof display === "string" ? toSpoken(display, voice.lexicon) : display;
  if (result.problems.length > 0) {
    throw new Error(`spokenForVoice: no spoken form: ${result.problems.join("; ")}`);
  }
  return {
    spoken: result.spoken,
    spans: result.spans,
    sent: voice.inline ? inlinePronunciations(result.spoken, voice.lexicon) : result.spoken,
  };
}

export function spokenForVoice(display: string, voice: CourseVoice): string {
  return voiceText(display, voice).sent;
}
