import { expect, it } from "vitest";
import { withContentLanguage } from "../language.ts";
import { checkExampleReasoning } from "./circular-example.ts";
import { checkClosingContext } from "./closing-context.ts";
import { checkOverviewCases } from "./intro-no-examples.ts";
import { checkDenseTerms } from "./jargon.ts";

it("recognizes a Spanish circular definition and distinguishes a genuine example", () => {
  withContentLanguage("es", () => {
    const gate = (text: string) => checkExampleReasoning(text, "mapa", []).circular;
    expect(gate("El mapa es un tipo de mapa.").pass).toBe(false);
    expect(gate("El plano del centro es un mapa.").pass).toBe(true);
  });
});

it("keeps a Spanish closing paragraph understandable on its own", () => {
  withContentLanguage("es", () => {
    const concept = { term: "mapa", alternates: [], otherTerms: [] };
    const gate = (close: string) => checkClosingContext(`Uno.\n\nDos.\n\n${close}`, concept);
    expect(gate("El mapa de ese ejemplo muestra una calle.").pass).toBe(false);
    expect(gate("Como vimos, el mapa muestra una calle.").pass).toBe(false);
    expect(gate("El mapa muestra una calle.").pass).toBe(true);
  });
});

it("applies the intro and curriculum language rules to Spanish prose", () => {
  withContentLanguage("es", () => {
    expect(checkOverviewCases("Por ejemplo, un mapa.", [], [], new Set()).pass).toBe(false);
    expect(checkDenseTerms("En esta lección veremos el mapa.").pass).toBe(false);
    expect(checkDenseTerms("La escala del mapa usa una unidad de longitud.").pass).toBe(true);
  });
});
