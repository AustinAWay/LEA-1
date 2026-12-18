import { SaxesParser } from "saxes";
import sharp from "sharp";
import { expect, it } from "vitest";
import { withContentLanguage } from "../../language.ts";
import { renderScene } from "./scene.ts";
import type { Scene } from "./scene-schema.ts";

const flow = {
  kind: "flow",
  title: "Binary search",
  steps: [
    { icon: "array", label: "Ordered list" },
    { icon: "lens", label: "Check midpoint" },
    { icon: "arrow", label: "Discard half" },
  ],
} satisfies Scene;
const worked = {
  kind: "worked",
  title: "Isolate the variable",
  steps: [
    { expression: "2x + 3 = 11", reason: "Start with the equation" },
    { expression: "2x = 8", reason: "Subtract three on both sides" },
    { expression: "x = 4", reason: "Divide both sides by two" },
  ],
} satisfies Scene;
const retrieval = {
  kind: "retrieval",
  question: "Which end of a queue empties first?",
  answer: "The front",
} satisfies Scene;
const chart = {
  kind: "quantities",
  title: "Trip length",
  unit: "km",
  items: [
    { label: "North", value: 4.5 },
    { label: "South", value: 9 },
  ],
} satisfies Scene;

const scenes: Scene[] = [
  flow,
  worked,
  retrieval,
  chart,
  {
    kind: "concept",
    subject: { icon: "neuron", label: "Axon" },
    detail: "A nerve impulse travels along the axon.",
  },
  {
    kind: "cycle",
    title: "Water cycle",
    steps: [
      { icon: "sun", label: "Evaporation" },
      { icon: "cloud", label: "Condensation" },
      { icon: "drop", label: "Precipitation" },
    ],
  },
  {
    kind: "compare",
    title: "Queue and stack",
    left: { label: "Queue", icon: "array", detail: "First in, first out" },
    right: { label: "Stack", icon: "stack", detail: "Last in, first out" },
  },
];

it.each(scenes)("paints a deterministic animated 720p $kind diagram", async (scene) => {
  const frames = new Set<string>();
  for (const progress of [0, 0.25, 0.5, 0.8, 1]) {
    const svg = renderScene(scene, progress, {});
    expect(renderScene(scene, progress, {})).toBe(svg);
    expect(svg).not.toMatch(/NaN|Infinity|<script|<foreignObject|\bhref=/i);
    const { data, info } = await sharp(Buffer.from(svg))
      .removeAlpha()
      .raw()
      .toBuffer({ resolveWithObject: true });
    expect(info).toMatchObject({ width: 1280, height: 720, channels: 3 });
    const preview = await sharp(data, { raw: info }).resize(80, 45).png().toBuffer();
    frames.add(preview.toString("base64"));
  }
  expect(frames.size).toBeGreaterThanOrEqual(4);
});

it("keeps answers out of early frames even if the topic names the answer", () => {
  const context = { topic: retrieval.answer };
  expect(renderScene(retrieval, 0.5, context)).not.toContain(retrieval.answer);
  expect(renderScene(retrieval, 0.9, context)).toContain(retrieval.answer);
  expect(renderScene(retrieval, 0.8, { revealAt: 0.85 })).not.toContain(retrieval.answer);
  expect(renderScene(retrieval, 0.9, { revealAt: 0.85 })).toContain(retrieval.answer);
  expect(renderScene(retrieval, 1, { revealAt: 1 })).not.toContain(retrieval.answer);
  expect(renderScene(retrieval, 0, { revealAt: 0 })).toContain(retrieval.answer);
});

function transcript(svg: string) {
  const text: string[] = [];
  const parser = new SaxesParser();
  parser.on("text", (value) => text.push(value.trim()));
  parser.write(svg).close();
  return text.filter(Boolean).join(" ");
}

it("builds reasoning one step at a time and keeps the preceding work", () => {
  for (const scene of [flow, worked]) {
    const [first, middle, last] = [0.1, 0.5, 1].map((t) => transcript(renderScene(scene, t, {})));
    scene.steps.forEach((step, index) => {
      const text = "expression" in step ? step.expression : step.label;
      expect(first?.includes(text)).toBe(index === 0);
      expect(middle?.includes(text)).toBe(index <= 1);
      expect(last).toContain(text);
    });
  }
});

it("uses decimal commas and separates the percent sign on Spanish graphics", () => {
  const items = [
    { label: "Norte", value: 4.5 },
    { label: "Sur", value: 9 },
  ];
  const proportional = {
    kind: "proportion",
    title: "Un tercio",
    partLabel: "parte",
    totalLabel: "partes",
    part: 1,
    total: 3,
  } satisfies Scene;
  withContentLanguage("es", () => {
    expect(renderScene({ ...chart, title: "Distancia", items }, 1, {})).toContain(">4,5<");
    expect(renderScene(proportional, 1, {})).toContain(">≈ 33,3 %<");
  });
  expect(renderScene(proportional, 1, {})).toContain(">≈ 33.3%<");
});

it("keeps zero quantities finite and shows exact numbers", async () => {
  const items = [
    { label: "A", value: 0 },
    { label: "B", value: 0 },
  ];
  const svg = renderScene({ ...chart, items }, 1, {});
  expect(svg).not.toMatch(/NaN|Infinity/);
  expect(svg.match(/>0</g)).toHaveLength(2);
  expect(renderScene(chart, 1, {})).toContain(">4.5<");
  expect(renderScene(chart, 1, {})).toContain(">9<");
  await expect(sharp(Buffer.from(svg)).png().toBuffer()).resolves.toBeInstanceOf(Buffer);
});

async function barArea(svg: string, top: number) {
  const pixels = await sharp(Buffer.from(svg))
    .extract({ left: 340, top, width: 640, height: 180 })
    .removeAlpha()
    .raw()
    .toBuffer();
  const colors = new Map<number, number>();
  const background = pixels.readUIntBE(0, 3);
  for (let i = 0; i < pixels.length; i += 3) {
    const color = pixels.readUIntBE(i, 3);
    if (color !== background) colors.set(color, (colors.get(color) ?? 0) + 1);
  }
  return Math.max(...colors.values());
}

it("preserves the 1 to 2 comparison throughout the bar animation", async () => {
  for (const time of [0, 0.25, 1]) {
    const svg = renderScene(chart, time, {});
    const first = await barArea(svg, 211);
    const second = await barArea(svg, 449);
    expect(first / second).toBeCloseTo(0.5, 1);
  }
});

it("keeps every decimal intact including when the unit is wide", () => {
  const items = [
    { label: "first", value: 1 / 3 },
    { label: "second", value: 3.141592653589793e-13 },
  ];
  const svg = renderScene({ ...chart, items, unit: "kilowatt-hours" }, 1, {});
  for (const { value } of items) expect(svg).toContain(`>${value}<`);
  expect(svg).toContain(">kilowatt-hours<");
});

it("keeps short calculations together instead of breaking inside parentheses", () => {
  const expression = "P(A | B) = P(A ∩ B) ÷ P(B)";
  const steps = [{ expression, reason: "Use the definition" }, ...worked.steps];
  expect(renderScene({ ...worked, steps }, 1, {})).toContain(`>${expression}<`);
});

it("preserves spaces inside code on the board", () => {
  const expression = 'let x = "a  b"';
  const scene = { ...worked, steps: [...worked.steps, { expression, reason: "Store the text" }] };
  expect(transcript(renderScene(scene, 1, {}))).toContain(expression);
});

it("renders markup as literal text including in topic captions", async () => {
  const svg = renderScene(
    {
      kind: "concept",
      subject: { label: "if (x < y && y > z)", icon: "code" },
      detail: '</text><script src="bad"/>',
    },
    1,
    { topic: "<image href='bad'/>" },
  );
  expect(svg).not.toMatch(/<image|<script/);
  expect(svg).toContain("&lt;script");
  expect(svg).toContain("&lt;image");
  expect(svg).toContain("&amp;&amp;");
  await expect(sharp(Buffer.from(svg)).png().toBuffer()).resolves.toBeInstanceOf(Buffer);
});

it("clamps sample positions and rejects non-finite times", () => {
  expect(renderScene(flow, -0.1, {})).toBe(renderScene(flow, 0, {}));
  expect(renderScene(flow, 1.1, {})).toBe(renderScene(flow, 1, {}));
  expect(() => renderScene(flow, NaN, {})).toThrow(RangeError);
  expect(() => renderScene(retrieval, 1, { revealAt: Infinity })).toThrow(RangeError);
});
