import { createPronunciationDict } from "../../src/pipeline/audio/cartesia.ts";
import {
  type CourseVoice,
  courseVoice,
  spokenForVoice,
} from "../../src/pipeline/audio/course-voice.ts";
import { encodeMp3WithFfmpeg, voiceAll } from "../../src/pipeline/audio/tts.ts";
import { loadVoiceProfile } from "../../src/pipeline/audio/voice-profile.ts";
import { isStandIn } from "../../src/pipeline/cost/cost-event.ts";
import type { CourseFile } from "../../src/pipeline/course/types.ts";
import { lexiconDigest } from "../../src/pipeline/display/pronunciation.ts";
import type { ContentLanguage } from "../../src/pipeline/language.ts";
import { localVoice } from "../../src/pipeline/model/stand-ins/voice.ts";
import type { RecordCost, ToolLayer } from "../../src/pipeline/tools/layer.ts";
import { pickVoice } from "../../src/pipeline/tools/pick.ts";
import { voiceTool } from "../../src/pipeline/tools/services.ts";

interface VoiceOptions {
  readonly language?: ContentLanguage;
  readonly courseFile: CourseFile | null;
  readonly profile: string | undefined;
  readonly apiKey: string | undefined;
  readonly layer: ToolLayer;
  readonly record: RecordCost;
  readonly audioDir: string;
  readonly scriptsDir: string;
  readonly concurrency: number;
  readonly wanted: readonly string[];
}

function scriptVoice({ layer, profile, language }: VoiceOptions) {
  if (isStandIn(layer.driver)) return localVoice(language ?? "en");
  const selected = loadVoiceProfile(profile);
  return language === "es" ? { ...selected, language } : selected;
}

export async function voiceScripts(options: VoiceOptions) {
  const { courseFile, apiKey, layer, record, concurrency, scriptsDir, audioDir, wanted } = options;
  const driver = layer.driver;
  const baseVoice = scriptVoice(options);

  const dictionaryKey = isStandIn(driver) ? undefined : apiKey;
  const course: CourseVoice = courseFile
    ? await courseVoice(
        courseFile,
        baseVoice,
        dictionaryKey ? (name, items) => createPronunciationDict(name, items, dictionaryKey) : null,
      )
    : {
        profile: baseVoice,
        lexicon: [],
        inline: false,
        pins: { modelId: baseVoice.modelId, pronunciationDictId: null },
      };
  const voice = course.profile;

  const say = voiceTool(
    layer,
    pickVoice(driver, voice, apiKey),
    record,
    { agent: null, stage: "5" },
    voice.modelId,
  );
  const results = await voiceAll(scriptsDir, audioDir, wanted, concurrency, voice, {
    driver,
    spoken: (display) => spokenForVoice(display, course),
    entriesFor: (spoken) => lexiconDigest(course.lexicon, spoken),
    synthesize: say,
    encodeMp3: encodeMp3WithFfmpeg,
  });
  return { results, voice, pins: course.pins };
}
