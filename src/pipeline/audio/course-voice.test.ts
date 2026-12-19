import { describe, expect, it } from "vitest";
import type { CourseFile, KitSayAs } from "../course/types.ts";
import { courseVoice, spokenForVoice } from "./course-voice.ts";
import type { VoiceProfile } from "./voice-profile.ts";

const base: VoiceProfile = {
  provider: "cartesia",
  voiceId: "v1",
  modelId: "sonic-3.6",
  language: "en",
  emotion: "",
};

const say = (text: string, pronunciation: string): KitSayAs => ({
  text,
  say: pronunciation,
  form: "soundsLike",
  source: "passage",
  caseSensitive: false,
});

function course(sayAs: KitSayAs[], voice?: CourseFile["voice"]): CourseFile {
  return {
    courseName: "Voyages",
    courseCode: "c1",
    ...(voice ? { voice } : {}),
    units: [
      {
        unit: 1,
        title: "u",
        lessons: [
          {
            id: "L1",
            title: "l",
            statement: "s",
            atoms: [],
            introMisconception: null,
            topics: [
              {
                id: "L1::t",
                term: "t",
                grain: "standalone",
                parentId: null,
                definition: "d",
                atoms: [],
                example: null,
                closing: { mode: "bound", scopeLimit: "b" },
                kit: { beats: [], otherNames: [], sayAs, exhibits: [], imageKind: "none" },
              },
            ],
          },
        ],
      },
    ],
  };
}

describe("courseVoice", () => {
  it("uploads one dictionary for the course and pins its id and the model", async () => {
    const calls: string[] = [];
    const result = await courseVoice(
      course([say("Taíno", "TY-ee-no"), say("Guanahani", "gwah-nah-HAH-nee")]),
      base,
      async (name, items) => {
        calls.push(`${name}:${items.map((item) => item.text).join(",")}`);
        return "pdict_9";
      },
    );
    expect(calls).toEqual(["Voyages (c1):Guanahani,Taíno"]);
    expect(result.profile).toMatchObject({ modelId: "sonic-3.6", pronunciationDictId: "pdict_9" });
    expect(result.pins).toMatchObject({ modelId: "sonic-3.6", pronunciationDictId: "pdict_9" });
    expect(result.pins.lexiconHash).toMatch(/^[0-9a-f]{16}$/);
  });

  it("keeps the model the course was first voiced with, whatever the default is now", async () => {
    const result = await courseVoice(
      course([], { modelId: "sonic-3.5-2026-05-01", pronunciationDictId: null }),
      { ...base, modelId: "sonic-4" },
      null,
    );
    expect(result.profile.modelId).toBe("sonic-3.5-2026-05-01");
  });

  it("writes each pronunciation into the spoken text when the dictionary upload fails", async () => {
    const result = await courseVoice(course([say("Taíno", "TY-ee-no")]), base, async () => {
      throw new Error("down");
    });
    expect(result.inline).toBe(true);
    expect(result.profile.pronunciationDictId).toBeNull();
    expect(spokenForVoice("The Taíno met them in 1492.", result)).toBe(
      "The TY-ee-no met them in fourteen ninety-two.",
    );
  });

  it.each([
    ["system", "system-win32"],
    ["kokoro", "kokoro-v1.0"],
  ] as const)(
    "spells pronunciations inline for the %s voice and ignores Cartesia pins",
    async (provider, modelId) => {
      const system: VoiceProfile = { ...base, provider, modelId };
      const pinned = course([say("Taíno", "TY-ee-no")], {
        modelId: "sonic-3.5",
        pronunciationDictId: "pdict_old",
      });
      const result = await courseVoice(pinned, system, async () => {
        throw new Error("a computer voice has no dictionary");
      });
      expect(result.profile).toMatchObject({ modelId, pronunciationDictId: null });
      expect(result.pins).toMatchObject({ modelId, pronunciationDictId: null });
      expect(spokenForVoice("The Taíno sailed.", result)).toBe("The TY-ee-no sailed.");
    },
  );

  it("refuses a script with a symbol the voice has no word for", async () => {
    const result = await courseVoice(course([]), base, null);
    expect(() => spokenForVoice("one ∑ two", result)).toThrow(/no spoken form/);
  });
});

describe("a pinned dictionary", () => {
  const pinned = (hash: string | null) => ({
    modelId: "sonic-3.6",
    pronunciationDictId: "pdict_old",
    lexiconHash: hash,
  });

  it("is reused while the course's pronunciation entries have not changed", async () => {
    const first = await courseVoice(
      course([say("Taíno", "TY-ee-no")]),
      base,
      async () => "pdict_old",
    );
    let uploads = 0;
    const again = await courseVoice(
      course([say("Taíno", "TY-ee-no")], pinned(first.pins.lexiconHash ?? null)),
      base,
      async () => {
        uploads += 1;
        return "pdict_new";
      },
    );
    expect(uploads).toBe(0);
    expect(again.profile.pronunciationDictId).toBe("pdict_old");
  });

  it("is replaced when an entry was added or edited after it was made", async () => {
    const result = await courseVoice(
      course([say("Taíno", "TY-ee-no"), say("Guanahani", "gwah-nah-HAH-nee")], pinned("stale")),
      base,
      async () => "pdict_new",
    );
    expect(result.profile.pronunciationDictId).toBe("pdict_new");
    expect(result.pins.lexiconHash).not.toBe("stale");
  });

  it("writes a longer phrase before a shorter name inside it", async () => {
    const result = await courseVoice(
      course([say("Santa", "SAN-tuh"), say("Santa Maria", "SAN-tuh mah-REE-uh")]),
      base,
      async () => {
        throw new Error("down");
      },
    );
    expect(spokenForVoice("The Santa Maria sailed.", result)).toBe(
      "The SAN-tuh mah-REE-uh sailed.",
    );
  });
});
