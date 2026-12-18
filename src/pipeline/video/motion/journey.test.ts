import sharp from "sharp";
import { expect, it } from "vitest";
import { withContentLanguage } from "../../language.ts";
import { positionAt } from "./journey.ts";
import { renderScene } from "./scene.ts";
import { sceneSchema } from "./scene-schema.ts";

const stops = [
  { at: 0, position: 0 },
  { at: 3, position: 12 },
  { at: 5, position: 12 },
  { at: 8, position: 0 },
];
const scene = {
  kind: "journey" as const,
  readout: "totals" as const,
  title: "Out and back",
  distanceUnit: "m",
  timeUnit: "s",
  timeLabel: "Elapsed time",
  positionLabel: "Position",
  distanceLabel: "Distance",
  displacementLabel: "Displacement",
  stops,
};

it.each([
  [-1, 0, 0, 0],
  [1.5, 6, 6, 6],
  [3, 12, 12, 12],
  [4, 12, 12, 12],
  [5, 12, 12, 12],
  [6.5, 6, 18, 6],
  [8, 0, 24, 0],
  [100, 0, 24, 0],
])("moves, waits and reverses exactly at %s seconds", (at, position, distance, displacement) => {
  expect(positionAt(stops, at)).toMatchObject({ position, distance, displacement });
});

it("keeps distance nondecreasing and displacement signed for every three-leg path in a five-position grid", () => {
  for (let code = 0; code < 625; code++) {
    const points = [0, 1, 2, 3].map((n) => ({
      at: n,
      position: (Math.floor(code / 5 ** n) % 5) - 2,
    }));
    let last = 0;
    const first = points[0]?.position ?? 0;
    for (let i = 0; i <= 12; i++) {
      const p = positionAt(points, i / 4);
      if (
        p.distance < last ||
        p.distance < Math.abs(p.displacement) ||
        p.displacement !== p.position - first
      )
        throw new Error(`Inconsistent trip ${code} at ${p.at}`);
      last = p.distance;
    }
    const path = points
      .slice(1)
      .reduce((sum, p, i) => sum + Math.abs(p.position - (points[i]?.position ?? 0)), 0);
    expect(last).toBe(path);
  }
});
it("separates the motion prompt from the solution and rasterizes each phase", async () => {
  const unique = new Set<string>();
  for (const t of [0, 0.23, 0.4, 0.67, 1]) {
    const svg = renderScene({ ...scene, readout: "route" }, t, {});
    expect(svg).not.toMatch(/NaN|Infinity|24 m|Displacement|Distance|href=/u);
    expect(svg).toContain("Elapsed time");
    unique.add((await sharp(Buffer.from(svg)).resize(300).png().toBuffer()).toString("base64"));
  }
  expect(unique.size).toBe(5);
  const solution = renderScene(scene, 1, {});
  expect(solution).toContain(">24 m<");
  expect(solution).toContain("Displacement");
  expect(solution).not.toContain("≈");
});
it("shows decimal commas on the Spanish train's clock and position readout", () => {
  const trip = {
    ...scene,
    readout: "route" as const,
    positionLabel: "Posición",
    timeLabel: "Tiempo",
  };
  const frame = withContentLanguage("es", () => renderScene(trip, 0.09, {}));
  expect(frame).toContain(">≈ 0,5 s<");
  expect(frame).toContain(">≈ 2 m<");
});

it("uses endpoints even for a negative initial position, a reversal or a stationary object", () => {
  const stops = [
    { at: 0, position: -1 },
    { at: 4, position: 2 },
    { at: 9, position: -7 },
  ];
  expect(positionAt(stops, 9)).toMatchObject({ distance: 12, displacement: -6 });
  const negative = renderScene({ ...scene, stops }, 1, {});
  expect(negative).toContain(">-6 m<");
  expect(negative).toContain(">12 m<");
  const still = renderScene(
    {
      ...scene,
      stops: [
        { at: 0, position: 11 },
        { at: 2, position: 11 },
      ],
    },
    1,
    {},
  );
  expect(still).not.toMatch(/NaN|Infinity/u);
  expect(still.match(/>0 m</gu)).toHaveLength(2);
});
it.each([
  { stops: [{ at: 0, position: 0 }] },
  { stops: [{ at: 1, position: 0 }, ...stops] },
  { stops: [...stops, { at: 8, position: 7 }] },
  { stops: [...stops, { at: 6, position: 2 }] },
  { stops: [...stops, { at: 9, position: Infinity }] },
  { stops: [...stops, { at: 9, position: 0.5 }] },
  { positionLabel: "distance" },
  { distance: 7 },
  { readout: "claims" },
])("refuses a malformed trip", (change) => {
  expect(sceneSchema.safeParse({ ...scene, ...change }).success).toBe(false);
});
it("can explain distance without giving away displacement and vice versa", () => {
  const first = renderScene({ ...scene, readout: "distance" }, 1, {});
  const second = renderScene({ ...scene, readout: "displacement" }, 1, {});
  expect(first).toContain(">24 m<");
  expect(first).not.toContain("Displacement");
  expect(second).toContain("Displacement");
  expect(second).not.toMatch(/>24 m<|Distance/u);
});
