import { describe, expect, it } from "vitest";
import { scriptedDeps } from "../../atoms/fixtures/scripted.ts";
import { withContentLanguage } from "../../language.ts";
import { directMotion } from "./director.ts";
import { board, take } from "./fixtures.test-support.ts";
import type { Scene } from "./scene-schema.ts";
import { compileStoryboard } from "./storyboard.ts";

function plan(scene: Scene) {
  const input = board();
  Object.assign(input.parts[0]?.shots[0] ?? {}, { scene });
  return compileStoryboard([take()], input).report.calculations;
}

function example(expression: string) {
  return {
    kind: "worked",
    title: "Calculate",
    steps: [
      { expression, reason: "Use the values" },
      { expression: "Check the units", reason: "Verify the result" },
    ],
  } satisfies Scene;
}

function spanishCalculation(expression: string) {
  const input = board();
  const shots = input.parts[0]?.shots;
  if (!shots?.[0] || !shots[1]) throw new Error("Missing calculation or practice");
  shots[0].scene = {
    kind: "worked",
    title: "Calcula",
    steps: [
      { expression, reason: "Usa los datos" },
      { expression: "Revisa las unidades", reason: "Comprueba el resultado" },
    ],
  };
  shots[1].scene = { kind: "retrieval", question: "¿Qué grupo?", answer: "Todos los positivos." };
  return withContentLanguage("es", () => compileStoryboard([take()], input).report.calculations);
}

describe("worked calculations", () => {
  it("recomputes Spanish decimal commas and blocks incorrect approximations", () => {
    for (const expression of ["0,1 + 0,2 = 0,3", "1/3 ≈ 33,3 %", "Proporción = 5/8 = 62,5 %"]) {
      expect(spanishCalculation(expression)).toMatchObject([
        { steps: [{ expression, status: "recomputed" }, { status: "review" }] },
      ]);
    }
    expect(() => spanishCalculation("1/3 ≈ 33,4 %")).toThrow(/incorrect calculation/);
    expect(() => spanishCalculation("0,1 + 0,2 = 0,4")).toThrow(/incorrect calculation/);
    expect(spanishCalculation("1,2,3 = 123")).toMatchObject([
      { steps: [{ status: "review" }, { status: "review" }] },
    ]);
  });

  it.each([
    "9 ÷ 10 = 90%",
    "Recall = 9 / 15 = 60%",
    "1/3 ≈ 33.3%",
    "4/7 ≈ 57%",
    "5 × 20% = 1",
    "−2 m − 0 m = −2 m",
    "2 km = 2000 m",
    "30 cm + 0.4 m = 70 cm",
    "3² + 4² = 5²",
    "1½ ÷ 3 = 0.5",
    "0.1 + 0.2 = 0.3",
    "0 ≤ 1/4 < 1",
  ])("recomputes %s with the notation checker", (expression) => {
    expect(plan(example(expression))).toMatchObject([
      {
        shot: 1,
        kind: "worked",
        steps: [{ expression, status: "recomputed" }, { status: "review" }],
      },
    ]);
  });

  it.each([
    "9 ÷ 10 = 10%",
    "Recall = 9 / 15 = 90%",
    "1/3 = 33.3%",
    "1/3 ≈ 33.4%",
    "1/0 = 0",
    "2 × (4 + 1) = 9",
    "−2 m − 0 m = 2 m",
    "2 km = 200 m",
    "1 m = 1 s",
    "2² + 4² = 6²",
    "0.1 > 0.2",
    "1/4 = 0.25 = 75%",
  ])("blocks a wrong step before proof files are produced for %s", (expression) => {
    expect(() => plan(example(expression))).toThrow(/shot 1 step 1: incorrect calculation/);
  });

  it.each([
    "P(A | B) = P(A ∩ B) ÷ P(B)",
    "2x + 3 = 11",
    "a = 5",
    "m = 2",
    "1 m + t = 5 m",
    "let y = 4",
    "x / y = 0.3",
    "3.1415926535897932384 = π",
  ])("leaves %s to the reviewer", (expression) => {
    expect(plan(example(expression))).toMatchObject([
      { steps: [{ status: "review" }, { status: "review" }] },
    ]);
  });

  it("sends the specific error to the director before showing the reviewer any shot", async () => {
    const { deps, asked } = scriptedDeps((req) => {
      if (req.agent === "scriptAccuracyJudge")
        return {
          record: {
            reviews: [1, 2].map((shot) => ({
              shot,
              result: "approve",
              note: "Matches the lesson",
            })),
          },
        };
      const shots = board().parts[0]?.shots ?? [];
      const fixed = req.user.includes("incorrect calculation in 9/10 = 10%");
      Object.assign(shots[0] ?? {}, { scene: example(fixed ? "9/10 = 90%" : "9/10 = 10%") });
      return { record: { shots } };
    });
    const result = await directMotion([take()], deps);
    expect(result.board.parts[0]?.shots[0]?.scene).toEqual(example("9/10 = 90%"));
    expect(asked.map((r) => r.agent)).toEqual([
      "scriptWriter",
      "scriptWriter",
      "scriptAccuracyJudge",
    ]);
    expect(asked[2]?.user).not.toContain("9/10 = 10%");
  });
});

it("records both denominators, exclusive counts and the union in the same order as the overlap", () => {
  expect(
    plan({
      kind: "overlap",
      title: "Two groups",
      sharedLabel: "Hits",
      shared: 9,
      left: { label: "Flags", total: 10 },
      right: { label: "Spam", total: 15 },
    }),
  ).toEqual([
    {
      kind: "overlap",
      shot: 1,
      union: 16,
      left: { part: 9, total: 10, remainder: 1, percentage: "= 90%" },
      right: { part: 9, total: 15, remainder: 6, percentage: "= 60%" },
    },
  ]);
});

it("uses the visible fraction's rounding rule for a repeating percentage", () => {
  expect(
    plan({
      kind: "proportion",
      title: "One third",
      partLabel: "Shown",
      totalLabel: "All",
      part: 1,
      total: 3,
    }),
  ).toMatchObject([{ percentage: "≈ 33.3%", remainder: 2 }]);
});
