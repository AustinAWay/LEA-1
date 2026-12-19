import { createPronunciationDict } from "../../src/pipeline/audio/cartesia.ts";
import {
  type CourseVoice,
  courseVoice,
  spokenForVoice,
} from "../../src/pipeline/audio/course-voice.ts";
import { kokoroVoiceProfile } from "../../src/pipeline/audio/kokoro-voice.ts";
import { systemVoiceProfile } from "../../src/pipeline/audio/system-voice.ts";
import { encodeMp3WithFfmpeg, voiceAll } from "../../src/pipeline/audio/tts.ts";
import {
  isComputerVoice,
  loadVoiceProfile,
  type VoiceProfile,
} from "../../src/pipeline/audio/voice-profile.ts";
import { isStandIn } from "../../src/pipeline/cost/cost-event.ts";
import type { CourseFile } from "../../src/pipeline/course/types.ts";
import { lexiconDigest } from "../../src/pipeline/display/pronunciation.ts";
import { LOCAL_VOICE } from "../../src/pipeline/model/stand-ins/voice.ts";
import type { RecordCost, ToolLayer } from "../../src/pipeline/tools/layer.ts";
import { pickVoice } from "../../src/pipeline/tools/pick.ts";
import { voiceTool } from "../../src/pipeline/tools/services.ts";

export type BuiltInVoice = "system" | "kokoro";

function baseVoiceFor(options: VoiceOptions): VoiceProfile {
  if (options.builtIn === "system") return systemVoiceProfile();
  if (options.builtIn === "kokoro") return kokoroVoiceProfile();
  if (isStandIn(options.layer.driver)) return LOCAL_VOICE;
  return loadVoiceProfile(options.profile);
}

interface VoiceOptions {
  readonly courseFile: CourseFile | null;
  readonly profile: string | undefined;
  /** A free voice on this computer instead of a paid provider. */
  readonly builtIn?: BuiltInVoice | null;
  readonly apiKey: string | undefined;
  readonly layer: ToolLayer;
  readonly record: RecordCost;
  readonly audioDir: string;
  readonly scriptsDir: string;
  readonly concurrency: number;
  readonly wanted: readonly string[];
}

export async function voiceScripts(options: VoiceOptions) {
  const { courseFile, apiKey, layer, record, concurrency, scriptsDir, audioDir, wanted } = options;
  const driver = layer.driver;
  const baseVoice = baseVoiceFor(options);
  const free = isComputerVoice(baseVoice);

  const dictionaryKey = free || isStandIn(driver) ? undefined : apiKey;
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

  const speak = pickVoice(driver, voice, apiKey);
  // A voice on this computer costs nothing, so it skips the metered provider layer.
  const say = free
    ? speak
    : voiceTool(layer, speak, record, { agent: null, stage: "5" }, voice.modelId);
  const results = await voiceAll(scriptsDir, audioDir, wanted, concurrency, voice, {
    driver,
    spoken: (display) => spokenForVoice(display, course),
    entriesFor: (spoken) => lexiconDigest(course.lexicon, spoken),
    synthesize: say,
    encodeMp3: encodeMp3WithFfmpeg,
  });
  return { results, voice, pins: course.pins };
}
