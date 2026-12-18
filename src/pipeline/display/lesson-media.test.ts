import { expect, it } from "vitest";
import { withContentLanguage } from "../language.ts";
import { imageWord, placeExhibit, scriptSentences } from "./lesson-media.ts";

it("credits the right Spanish fact across accent encodings without matching shared filler", () => {
  withContentLanguage("es", () => {
    const atoms = [
      { id: "song", statement: "La música moderna." },
      { id: "physics", statement: "La física moderna." },
      { id: "other", statement: "¿Para qué sirve la pantalla?" },
    ];
    const text = "«¿Para qué?» Mu\u0301sica moderna.";
    expect(scriptSentences(text, atoms)).toEqual([
      { text: "«¿Para qué?»", firstWord: 0, atomIds: [] },
      { text: "Mu\u0301sica moderna.", firstWord: 2, atomIds: ["song"] },
    ]);
  });
});

it("places Spanish images and worked steps at the word spoken, preserving display offsets", () => {
  withContentLanguage("es", () => {
    const text = "La imagen muestra el núcleo. Observa la división celular.";
    const sentences = scriptSentences(text, []);
    expect(
      imageWord(text, sentences, {
        topicName: "La célula",
        alt: "Una imagen del nu\u0301cleo de una célula.",
        shows: [],
      }),
    ).toBe(4);
    expect(placeExhibit(sentences, [], ["nu\u0301cleo", "división"], text)).toEqual({
      shownAtWord: 4,
      stepAtWord: [4, 7],
    });
  });
});
