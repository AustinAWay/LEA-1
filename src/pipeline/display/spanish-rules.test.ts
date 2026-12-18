import { describe, expect, it } from "vitest";
import { withContentLanguage } from "../language.ts";
import { toSpoken } from "./normalize.ts";

describe("Spanish speech", () => {
  it.each([
    ["¿Cuánto suman 2 y 3? ¡5!", "¿Cuánto suman dos y tres? ¡cinco!"],
    ["En 1492 llegó a América.", "En mil cuatrocientos noventa y dos llegó a América."],
    ["El 12,5 % de 40", "El doce coma cinco por ciento de cuarenta"],
    ["3.14", "tres punto uno cuatro"],
    ["1/2 y 3/4", "un medio y tres cuartos"],
    ["2x + 3 − 1 = 12", "dos x más tres menos uno igual a doce"],
    ["x² ≤ 9", "x al cuadrado es menor o igual que nueve"],
    ["x³ + y^4", "x al cubo más y elevado a cuatro"],
    ["A la 1:00 y a las 14:30.", "A la una en punto y a las catorce treinta."],
    ["1 km, 21 km y 5 kg", "un kilómetro, veintiún kilómetros y cinco kilogramos"],
    ["$5.20", "cinco dólares con veinte centavos"],
    ["$1,200.00", "mil doscientos dólares"],
    ["1.250,50 €", "mil doscientos cincuenta euros con cincuenta céntimos"],
    ["25 000 y 25\u202f000", "veinticinco mil y veinticinco mil"],
    ["5-10 % y 3–7 %", "cinco a diez por ciento y tres a siete por ciento"],
    ["En el siglo XXI", "En el siglo veintiuno"],
    ["H₂O y CO₂", "H dos O y C O dos"],
    ["1 año, 1 hora y 21 minutos", "un año, una hora y veintiún minutos"],
    ["5 km/h, 3 m² y 1 m³", "cinco kilómetros por hora, tres metros cuadrados y un metro cúbico"],
    ["«Pingüino» y «año»", "«Pingüino» y «año»"],
  ])("reads %s in Spanish", (display, spoken) => {
    expect(toSpoken(display, [], "es")).toMatchObject({ display, spoken, problems: [] });
  });

  it("normalizes decomposed Spanish accents without shifting the source offsets", () => {
    const display = "La nin\u0303a vio 2 aves.";
    const { spoken, spans } = toSpoken(display, [], "es");
    expect(spoken).toBe("La niña vio dos aves.");
    expect(
      spans.map((span) => [
        display.slice(span.displayStart, span.displayEnd),
        spoken.slice(span.spokenStart, span.spokenEnd),
      ]),
    ).toEqual([
      ["n\u0303", "ñ"],
      ["2", "dos"],
    ]);
  });

  it("keeps number spans aligned with the display text between accented words", () => {
    const result = withContentLanguage("es", () => toSpoken("¿Cuántos años? 22 años."));
    expect(result.spoken).toBe("¿Cuántos años? veintidós años.");
    expect(result.spans).toEqual([
      { displayStart: 15, displayEnd: 17, spokenStart: 15, spokenEnd: 24 },
    ]);
    expect(toSpoken("22").spoken).toBe("twenty-two");
  });

  it("keeps the spoken-form gate for unknown symbols and abbreviations", () => {
    expect(toSpoken("SQL ∑", [], "es").problems).toEqual([
      'abbreviation "SQL" has no pronunciation entry',
      'no spoken form for "∑"',
    ]);
  });
});
