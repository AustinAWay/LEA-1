import { describe, expect, it } from "vitest";
import { isStandInPiece } from "./stand-in-piece.ts";
import { LOCAL_VOICE, localVoice } from "./voice.ts";

const checkedBy = "checked_by";
const fileId = "file_id";

describe("isStandInPiece", () => {
  it("marks a piece checked by the stand-in checker, for every checked kind", () => {
    for (const kind of ["atom", "script", "image", "question"] as const) {
      expect(isStandInPiece(kind, { [checkedBy]: "stand-in" })).toBe(true);
      expect(isStandInPiece(kind, { [checkedBy]: "openai" })).toBe(false);
      expect(isStandInPiece(kind, { [checkedBy]: null })).toBe(false);
    }
  });

  it("marks audio voiced by the edit rebuild stand-in or the local espeak voice", () => {
    expect(isStandInPiece("audio", { voice: "stand-in", [fileId]: null })).toBe(true);
    expect(isStandInPiece("audio", { voice: LOCAL_VOICE.voiceId })).toBe(true);
    expect(isStandInPiece("audio", { voice: localVoice("es").voiceId })).toBe(true);
    expect(isStandInPiece("audio", { voice: "a0e99841-438c-4a64-b679-ae501e7d6091" })).toBe(false);
  });
});
