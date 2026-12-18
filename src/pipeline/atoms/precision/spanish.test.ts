import { expect, it } from "vitest";
import { withContentLanguage } from "../../language.ts";
import { refinementNeed } from "./atomicity.ts";
import { claimProblem, quoteProblem } from "./support.ts";

const check = (statement: string, quote: string) =>
  withContentLanguage("es", () => claimProblem({ statement, quote, notation: null }));

it.each([
  ["En invierno, el consumo sube.", "el consumo sube."],
  ["Solo algunas plantas sobreviven.", "algunas plantas sobreviven."],
  ["La válvula se abre si aumenta la presión.", "La válvula se abre"],
  ["La masa es de 3,2 kilogramos.", "La masa es de 3,2"],
  ["La pérdida es de 7 por ciento.", "La pérdida es de 7"],
  ["El agua se congela a 0 °C.", "El agua se congela"],
])("keeps the complete Spanish condition or measurement in %s", (passage, quote) => {
  withContentLanguage("es", () => {
    expect(quoteProblem(quote, passage)).toMatch(/quote/);
    expect(quoteProblem(passage, passage)).toBeNull();
  });
});

it("splits independent predicates, retains a common condition and checks each claim", () => {
  const quote = "A una atmósfera, el agua se congela a 0 °C y hierve a 100 °C.";
  expect(check(quote, quote)).toContain("separate claims");
  expect(check("A una atmósfera, el agua se congela a 0 °C.", quote)).toBeNull();
  expect(check("A una atmósfera, el agua hierve a 100 °C.", quote)).toBeNull();
  expect(check("A una atmósfera, el agua hierve a 0 °C.", quote)).toBeTruthy();
  expect(check("El agua se congela a 0 °C.", quote)).toMatch(/condition/);
});

it("keeps a shared subject without transferring or dropping a negation", () => {
  const quote = "El aire no se enfría y no se calienta.";
  expect(check(quote, quote)).toContain("separate claims");
  expect(check("El aire no se calienta.", quote)).toBeNull();
  expect(check("El aire se calienta.", quote)).toBeTruthy();
  const contrast = "El aire no se enfría, pero se calienta.";
  expect(check("El aire se calienta.", contrast)).toBeNull();
  expect(check("El aire no se calienta.", contrast)).toBeTruthy();
});

it("preserves the modality of paired infinitives without splitting a pair of nouns", () => {
  const quote = "Una planta puede absorber agua y liberar oxígeno.";
  expect(check(quote, quote)).toContain("separate claims");
  expect(check("Una planta puede liberar oxígeno.", quote)).toBeNull();
  expect(check("Una planta libera oxígeno.", quote)).toBeTruthy();
  const intact = "Una planta puede absorber agua y sales.";
  expect(check(intact, intact)).toBeNull();
});

it("avoids splitting ranges and keeps source language, quantities and named subjects", () => {
  const range = "La masa de la caja está entre 2 y 5 kilogramos.";
  expect(check(range, range)).toBeNull();
  expect(check("La masa de la caja está entre 2 y 5.", range)).toBeTruthy();
  expect(check("Solo el aire se calienta.", "Only the air heats up.")).toBeTruthy();
  expect(check("Esto es muy importante.", "Esto es muy importante.")).toMatch(/subject/);
  expect(check("La luz es muy importante.", "La luz es muy importante.")).toMatch(/specific/);
  expect(
    check("El aire se calienta y el agua se enfría.", "El aire se calienta y el agua se enfría."),
  ).toMatch(/separate/);
  expect(refinementNeed({ statement: "Water freezes and expands.", notation: null })).toEqual(
    "separate claims",
  );
});
