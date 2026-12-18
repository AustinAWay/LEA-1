import sharp from "sharp";
import { expect, it } from "vitest";
import { withContentLanguage } from "../../language.ts";
import { frame, gold, paper } from "./motion-theme.ts";
import { route, routePoint } from "./route.ts";
import type { Scene } from "./scene-schema.ts";

const stops = [0.125, 0.375, 0.5, 0.875];
const scene: Extract<Scene, { kind: "route" }> = {
  kind: "route",
  title: "Out and back",
  actor: "dolly",
  readout: "both",
  unit: "m",
  distanceLabel: "Distance",
  positionLabel: "Position",
  points: [
    { word: 1, position: 3 },
    { word: 4, position: 11 },
    { word: 6, position: 11 },
    { word: 11, position: -5 },
  ],
};

it.each([
  [0, 3, 0, 0],
  [0.125, 3, 0, 0],
  [0.25, 7, 4, 4],
  [0.375, 11, 8, 8],
  [0.45, 11, 8, 8],
  [0.5, 11, 8, 8],
  [0.6875, 3, 16, 0],
  [0.875, -5, 24, -8],
  [1, -5, 24, -8],
])(
  "tracks signed position and path length at shot fraction %s",
  (at, position, distance, displacement) => {
    expect(routePoint(scene, at, stops)).toEqual({ position, distance, displacement });
  },
);

it("varies speed smoothly on arrival and departure and holds every mark still during a pause", () => {
  expect(routePoint(scene, 0.1875, stops).position).toBeLessThan(5);
  expect(routePoint(scene, 0.3125, stops).position).toBeGreaterThan(9);
  expect(route(scene, 0.375, stops)).toBe(route(scene, 0.5, stops));
  expect(route(scene, 0, stops)).toBe(route(scene, 0.125, stops));
  expect(route(scene, 0.875, stops)).toBe(route(scene, 1, stops));
});

it("never subtracts distance on a reversal, even after crossing the origin repeatedly", () => {
  const points = [9999, -9999, 9999, -9999, 9999, -9999].map((position, word) => ({
    position,
    word: word + 1,
  }));
  const cues = [0, 0.15, 0.22, 0.389, 0.81, 1];
  let distance = 0;
  for (let frame = 0; frame <= 240; frame++) {
    const p = routePoint({ ...scene, points }, frame / 240, cues);
    expect(p.distance).toBeGreaterThanOrEqual(distance);
    expect(p.position).toBeGreaterThanOrEqual(-9999);
    expect(p.position).toBeLessThanOrEqual(9999);
    distance = p.distance;
  }
  expect(distance).toBe(99990);
});

it("requires one ordered, normalized cue per point", () => {
  for (const cues of [
    [],
    [0, 0.1, 1],
    [0, 0.1, 0.1, 1],
    [-1, 0, 0.5, 1],
    [0, 0.1, 0.2, 1.1],
    [0, 0.1, NaN, 1],
  ]) {
    expect(() => routePoint(scene, 0.5, cues)).toThrow(RangeError);
  }
  expect(() => routePoint(scene, NaN, stops)).toThrow(RangeError);
});

it("shows only the requested quantities, with exact signed values at word cues", () => {
  const distance = route({ ...scene, readout: "distance" }, 1, stops);
  const position = route({ ...scene, readout: "position" }, 1, stops);
  expect(distance).toContain(">Distance<");
  expect(distance).toContain(">24 m<");
  expect(distance).not.toMatch(/Position|>-5 m<|≈/u);
  expect(position).toContain(">Position<");
  expect(position).toContain(">-5 m<");
  expect(position).not.toMatch(/Distance|>24 m<|≈/u);
  expect(route(scene, 0.24, stops)).toContain("≈");
  const held = route(scene, 0.42, stops);
  expect(held).toContain(">8 m<");
  expect(held).toContain(">11 m<");
  expect(held).not.toMatch(/≈|seconds|elapsed|speed/iu);
});

it("keeps the Spanish counters consistent during movement and a stop", () => {
  withContentLanguage("es", () => {
    const trip = { ...scene, distanceLabel: "Distancia", positionLabel: "Posición" };
    const moving = route(trip, 0.25, stops);
    expect(moving).toContain(">≈ 4,0 m<");
    expect(moving).toContain(">≈ 7,0 m<");
    expect(route(trip, 0.42, stops)).toContain(">11 m<");
  });
});

it("escapes labels and units in every frame", async () => {
  const input = {
    ...scene,
    distanceLabel: "A & B",
    positionLabel: '<path id="bad"/>',
    unit: "<m&>",
  };
  const svg = frame(paper, route(input, 1, stops));
  expect(svg).toContain("A &amp; B");
  expect(svg).toContain("&lt;path id=&quot;bad&quot;/&gt;");
  expect(svg).toContain("-5 &lt;m&amp;&gt;");
  expect(svg).not.toMatch(/id="bad"|<m&>/u);
  await sharp(Buffer.from(svg)).png().toBuffer();
});

it("reports zero distance on a stationary route", () => {
  const still = {
    ...scene,
    points: [
      { word: 1, position: -8 },
      { word: 4, position: -8 },
    ],
  };
  const drawing = route(still, 0.25, [0, 1]);
  expect(route(still, 1, [0, 1])).toBe(drawing);
  expect(drawing).not.toMatch(/NaN|Infinity|≈/u);
  expect(drawing).toContain(">0 m<");
  expect(drawing).toContain(">-8 m<");
});

async function raster(body: string) {
  return sharp(Buffer.from(frame(paper, body)))
    .removeAlpha()
    .raw()
    .toBuffer();
}

it.each(["dolly", "train", "dot"] as const)(
  "keeps the %s on its rail and aligned with the signed position",
  async (actor) => {
    const blank = await raster("");
    for (const [t, x] of [
      [0, 640],
      [0.375, 1105],
      [0.6875, 640],
      [1, 175],
    ] as const) {
      const rgb = await raster(route({ ...scene, actor }, t, stops));
      expect(rgb.subarray(0, 175 * 1280 * 3).equals(blank.subarray(0, 175 * 1280 * 3))).toBe(true);
      expect(rgb.subarray(685 * 1280 * 3).equals(blank.subarray(685 * 1280 * 3))).toBe(true);
      const region = (left: number, right: number) => {
        for (let y = 175; y < 350; y++) {
          const start = (y * 1280 + left) * 3;
          const end = (y * 1280 + right) * 3;
          if (!rgb.subarray(start, end).equals(blank.subarray(start, end))) return true;
        }
        return false;
      };
      expect(region(0, 20)).toBe(false);
      expect(region(x - 20, x + 20)).toBe(true);
      expect(region(1260, 1280)).toBe(false);
    }
  },
);

it("does not count any part of the return leg before a turn at a fractional cue", () => {
  const points = [0, 6, 4].map((position, i) => ({ word: i + 1, position }));
  const before = routePoint({ ...scene, points }, 0.57 - Number.EPSILON, [0.06, 0.57, 1]);
  expect(before.distance).toBeLessThanOrEqual(6);
});

it("leaves the outbound distance visible when the route doubles back", async () => {
  const color = Buffer.from(gold.slice(1), "hex");
  function passes(rgb: Buffer, x: number) {
    let count = 0;
    let inside = false;
    for (let y = 374; y < 470; y++) {
      const offset = (y * 1280 + x) * 3;
      const painted = rgb.subarray(offset, offset + 60 * 3).includes(color);
      if (painted && !inside) count++;
      inside = painted;
    }
    return count;
  }
  const outbound = await raster(route(scene, 0.375, stops));
  const finish = await raster(route(scene, 1, stops));
  expect(passes(outbound, 750)).toBe(1);
  expect(passes(finish, 750)).toBe(2);
  expect(passes(outbound, 350)).toBe(0);
  expect(passes(finish, 350)).toBe(1);
});

it("marks the origin when crossing zero near an endpoint", () => {
  const points = [-1, 12].map((position, i) => ({ position, word: i + 1 }));
  const drawing = route({ ...scene, points }, 0, [0, 1]);
  expect(drawing).toContain(">-1<");
  expect(drawing).toContain(">0<");
  expect(drawing).toContain(">12<");
});
