import { expect, it } from "vitest";
import { readingProfile } from "./profile.ts";
import { spanishProse, spanishReadability } from "./spanish.ts";

it("counts Spanish vowel groups, silent letters and stressed hiatus across sentence boundaries", () => {
  expect(spanishReadability("¿Qué ves? Veo un río.")).toMatchObject({
    syllables: 7,
    sentences: 2,
    words: 5,
    score: 117.1,
  });
  expect(spanishReadability("guitarra, pingüino, ciudad, hoy.").syllables).toBe(9);
  expect(spanishReadability("río".normalize("NFD"))).toEqual(spanishReadability("río"));
  expect(spanishReadability("").score).toBe(0);
});

it("detects mixed narration and missing opening marks without rejecting technical names", () => {
  expect(spanishProse("Si cambias la tecla, ¿qué pasa con la ñ? ¡Pruébalo!")).toBeNull();
  expect(spanishProse("Usa \x60x ? y : z\x60 y luego prueba JavaScript.")).toBeNull();
  expect(spanishProse("Los términos son breves. What is the next step?")).toBeTruthy();
  expect(
    spanishProse("Lee la primera palabra de la lista y di qué es. This is the last line."),
  ).toMatch(/inglés/);
  expect(spanishProse("Qué ves? ¿Y ahora?")).toBeTruthy();
  expect(spanishProse("¿Y ahora")).toBeTruthy();
});

it("matches grade and audience names in Spanish", () => {
  expect(readingProfile("4.º grado").topicFkMax).toBe(4);
  expect(readingProfile("grado 7").topicFkMax).toBe(7);
  expect(readingProfile("niños de primaria").topicFkMax).toBe(5);
  expect(readingProfile("estudiantes universitarias").topicFkMax).toBe(12);
});
