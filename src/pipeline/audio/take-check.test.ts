import { describe, expect, it } from "vitest";
import { normToken, rejectTake, scriptTokens, spreadOnsets, tokenMismatch } from "./take-check.ts";

const tokens = scriptTokens("An atom's charge, 11 protons.");
const take = {
  words: ["An", "atom’s", "charge", "11", "protons"],
  starts: [0, 0.3, 0.7, 1.1, 1.4],
  ends: [0.25, 0.65, 1.05, 1.35, 1.9],
  durationSec: 2.2,
};

describe("normToken", () => {
  it("lowercases, unifies apostrophes, and drops punctuation", () => {
    expect(normToken("Atom’s,")).toBe("atom's");
    expect(normToken("70.")).toBe("70");
  });
});

describe("tokenMismatch", () => {
  it("accepts a one-for-one match despite punctuation", () => {
    expect(tokenMismatch(tokens, take.words)).toBeNull();
  });

  it("keeps Spanish letters distinct and accepts equivalent Unicode spellings", () => {
    expect(tokenMismatch(["¿Qué", "año?"], ["Que\u0301", "an\u0303o"])).toBeNull();
    expect(tokenMismatch(["sí"], ["sé"])).toMatch(/word 0/);
    expect(tokenMismatch(["año"], ["ao"])).toMatch(/word 0/);
  });

  it("names the first differing word", () => {
    expect(tokenMismatch(tokens, ["An", "atom's", "charges", "11", "protons"])).toBe(
      'token mismatch at word 2: script "charge," vs voice "charges" (5 vs 5 words)',
    );
  });

  it("reports a missing tail at the end", () => {
    expect(tokenMismatch(tokens, ["An", "atom's"])).toBe(
      'token mismatch at word 2: script "charge," vs voice "(end)" (2 vs 5 words)',
    );
    expect(tokenMismatch(["a"], ["a", "b"])).toMatch(/script "\(end\)" vs voice "b"/);
  });
});

describe("rejectTake", () => {
  it("keeps a good take", () => {
    expect(rejectTake(take, tokens)).toBeNull();
  });

  it("rejects audio shorter than the last word", () => {
    expect(rejectTake({ ...take, durationSec: 1.8 }, tokens)).toMatch(/audio truncated/);
  });

  it("rejects audio implausibly short for the word count", () => {
    const many = Array.from({ length: 52 }, () => "word");
    const fast = {
      words: many,
      starts: many.map(() => 0),
      ends: many.map(() => 0),
      durationSec: 11,
    };
    expect(rejectTake(fast, many)).toMatch(/audio truncated \(11\.0s for 52 words/);
  });

  it("rejects starts that go backwards and empty scripts", () => {
    expect(rejectTake({ ...take, starts: [0, 0.3, 0.2, 1.1, 1.4] }, tokens)).toBe(
      "word start times go backwards",
    );
    expect(rejectTake(take, [])).toBe("empty script");
  });
});

describe("spreadOnsets", () => {
  it("leaves distinct onsets alone and caps ends at the next onset", () => {
    const out = spreadOnsets([0, 0.5], [0.6, 0.9], ["aa", "bb"]);
    expect(out.starts).toEqual([0, 0.5]);
    expect(out.ends).toEqual([0.5, 0.9]);
  });

  it("spreads words quantized to one onset by their letter counts", () => {
    const out = spreadOnsets([1, 1, 1, 2], [1, 1, 1.4, 2.5], ["a", "bbb", "cccc", "d"]);
    expect(out.starts.map((s) => Number(s.toFixed(3)))).toEqual([1, 1.125, 1.5, 2]);
    expect(out.ends.map((e) => Number(e.toFixed(3)))).toEqual([1.03, 1.155, 1.53, 2.5]);
  });

  it("uses a minimum span for a quantized group at the very end", () => {
    const out = spreadOnsets([3, 3], [3, 3], ["ab", "ab"]);
    expect(out.starts).toEqual([3, 3.04]);
  });
});
