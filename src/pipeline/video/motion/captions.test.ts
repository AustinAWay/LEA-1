import { expect, it } from "vitest";
import { withContentLanguage } from "../../language.ts";
import { webVtt } from "./captions.ts";
import { board, take } from "./fixtures.test-support.ts";
import { assembleTimeline } from "./timeline.ts";

function captions(text: string, step = 0.3) {
  const words = text.split(" ").map((w, i) => ({ w, s: step * i, e: step * (i + 1) }));
  const timeline = assembleTimeline([take()], board());
  return webVtt([{ ...take(), words }], { ...timeline, clips: [] })
    .trim()
    .split("\n\n")
    .slice(1)
    .map((cue) => {
      const [time, ...lines] = cue.split("\n");
      return { time, lines, text: lines.join(" ") };
    });
}

it("keeps a trailing unit with its clause when a sentence runs past one caption", () => {
  const text = "The pause adds nothing, and the return trip adds another twelve meters.";
  const parts = captions(text);
  expect(parts.map((p) => p.text)).toEqual([
    "The pause adds nothing,",
    "and the return trip adds another twelve meters.",
  ]);
  expect(parts[1]?.time).toBe("00:00:02.200 --> 00:00:04.720");
});

it("balances a duration split even if every word fits on one line", () => {
  const text = "One two six ten one two six ten.";
  expect(captions(text, 0.56).map((p) => p.text)).toEqual(["One two six ten", "one two six ten."]);
});

it("uses two readable lines for a long cue without dividing the sentence in time", () => {
  const text = "Say six spam messages got caught and six more slipped through.";
  const [part] = captions(text);
  expect(part?.text).toBe(text);
  expect(part?.lines).toHaveLength(2);
  expect(part?.lines.every((line) => line.length <= 42)).toBe(true);
});

it("keeps sentence boundaries and WebVTT escapes intact", () => {
  expect(captions("A & B. x < y? y > x.").map((p) => p.text)).toEqual([
    "A &amp; B.",
    "x &lt; y?",
    "y &gt; x.",
  ]);
});

it("keeps Spanish questions and exclamations in separate cues with their quotation marks", () => {
  const parts = withContentLanguage("es", () => captions("«¿Dónde está?» «¡Aquí!» Sí."));
  expect(parts.map((p) => p.text)).toEqual(["«¿Dónde está?»", "«¡Aquí!»", "Sí."]);
});

it("preserves every timed word under multiple hard limits", () => {
  for (const step of [0.08, 0.2, 0.67, 1.4]) {
    for (let count = 1; count <= 90; count++) {
      const text = Array.from({ length: count }, (_, i) => "w".repeat((i % 9) + 1)).join(" ");
      const parts = captions(text, step);
      expect(parts.map((part) => part.text).join(" ")).toBe(text);
      for (const part of parts) {
        expect(part.text.length).toBeLessThanOrEqual(64);
        expect(part.text.split(" ").length * step).toBeLessThanOrEqual(4.00001);
        expect(part.lines.length).toBeLessThanOrEqual(2);
        expect(part.lines.every((line) => line.length <= 42)).toBe(true);
      }
    }
  }
});

it("keeps a pause and an indivisible long word intact", () => {
  const name = "x".repeat(65);
  expect(captions(`before ${name} after`).map((p) => p.text)).toEqual(["before", name, "after"]);
  const words = [
    { w: "Ask", s: 0, e: 0.3 },
    { w: "reply", s: 1.7, e: 2.3 },
  ];
  const timeline = assembleTimeline([take()], board());
  const vtt = webVtt([{ ...take(), words }], { ...timeline, clips: [] });
  expect(vtt).toContain(
    "00:00:01.000 --> 00:00:01.420\nAsk\n\n00:00:02.700 --> 00:00:03.420\nreply",
  );
});
