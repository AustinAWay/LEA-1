import { describe, expect, it } from "vitest";
import { asWordsFile, audioPathFor, round3 } from "./words-file.ts";

describe("words file", () => {
  it("accepts a timing file and rejects other JSON", () => {
    const file = { duration: 1, words: [{ w: "Hi", s: 0, e: 0.4 }] };
    expect(asWordsFile(file, "a").words).toHaveLength(1);
    expect(asWordsFile({ ...file, language: "es" }, "a").language).toBe("es");
    expect(() => asWordsFile({ ...file, language: 3 }, "invalid")).toThrow(/invalid/);
    expect(() => asWordsFile({ duration: 1, words: [{ w: "Hi" }] }, "b.json")).toThrow(/b\.json/);
    expect(() => asWordsFile(null, "c")).toThrow(/not a word-timing file/);
  });

  it("maps a timing file to its mp3", () => {
    expect(audioPathFor("/a/001-topic.words.json")).toBe("/a/001-topic.mp3");
  });

  it("rounds to milliseconds like Python round(x, 3)", () => {
    expect(round3(0.12345)).toBe(0.123);
    expect(round3(1.0005)).toBe(1);
    expect(round3(4.56789)).toBe(4.568);
    expect(round3(0.0625)).toBe(0.062);
    expect(round3(0.1875)).toBe(0.188);
  });
});
