import { expect, it } from "vitest";
import { withContentLanguage } from "../language.ts";
import { directInstructionGate } from "./direct-instruction.ts";

it.each([
  "What if the score changes?",
  "The score was eight. Your turn.",
  "Pause the video and add two.",
  "Count the words in the phrase.",
  "Can you add two.",
])("rejects a spoken response cue: %s", (text) => {
  expect(directInstructionGate(text).pass).toBe(false);
});

it("allows a complete worked example in the second person", () => {
  expect(
    directInstructionGate("You keep eight in mind and add two. The new score is ten.").pass,
  ).toBe(true);
});

it.each([
  "Suppose a train turns back.",
  "Imagine a train.",
  "Let's say a train stops.",
  "Picture this trip.",
  "For example, suppose it stops.",
])("models the case without directing the listener to invent it: %s", (lead) => {
  const text = `Distance counts the whole path.\n\n${lead}\n\nDistance counts both directions.`;
  expect(directInstructionGate(text).pass).toBe(true);
  expect(directInstructionGate(text, "declarative")).toMatchObject({
    pass: false,
    detail: expect.stringContaining("event"),
  });
});

it.each([
  "The picture shows a train.",
  "A train goes out, then comes back.",
  "A rider might imagine a shortcut.",
  "Supposed costs can differ from actual costs.",
])("allows a direct description: %s", (caseText) => {
  expect(
    directInstructionGate(`A rule.\n\n${caseText}\n\nA distinction.`, "declarative").pass,
  ).toBe(true);
});

it.each(["¡Ahora te toca!", "Cuenta los puntos.", "Haz una pausa.", "Repite después de mí."])(
  "blocks a Spanish response cue without a question mark: %s",
  (cue) => {
    expect(
      withContentLanguage("es", () => directInstructionGate(`Hay dos puntos. ${cue}`).pass),
    ).toBe(false);
  },
);

it("distinguishes Spanish narration from a direction to invent the case", () => {
  withContentLanguage("es", () => {
    const gate = (lead: string) =>
      directInstructionGate(`El viaje.\n\n${lead}\n\nLa distancia.`, "declarative");
    expect(gate("Por ejemplo, imagínate un tren.").pass).toBe(false);
    expect(gate("Supón que un tren se detiene.").pass).toBe(false);
    expect(gate("Un tren se detiene. Tú ves la señal.").pass).toBe(true);
  });
});
