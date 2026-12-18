import { inSpanish } from "../../language.ts";
import { decimal, fitText, writeText } from "./layout.ts";
import {
  at,
  disc,
  ease,
  fade,
  gold,
  ink,
  line,
  mint,
  repeat,
  shape,
  white,
} from "./motion-theme.ts";
import type { Scene } from "./scene-schema.ts";

type Proportion = Extract<Scene, { kind: "proportion" }>;

function dotGrid(part: number, total: number, time: number) {
  const columns = Math.min(total, Math.ceil(Math.sqrt(total * 1.5)));
  const rows = Math.ceil(total / columns);
  const cell = Math.min(158, 600 / columns, 395 / rows);
  const left = 365 - ((columns - 1) * cell) / 2;
  const top = 404 - ((rows - 1) * cell) / 2;
  return repeat(total, (i) => {
    const x = left + (i % columns) * cell;
    const y = top + Math.floor(i / columns) * cell;
    const cue = 0.24 + (0.36 * i) / Math.max(1, part - 1);
    const t = i < part ? ease(time, cue, cue + 0.13) : 0;
    const radius = cell * (0.374 + 0.022 * Math.sin(Math.PI * t));
    const scale = radius / 36;
    return at(
      x,
      y,
      disc(1.5, 3, 36.8, ink) +
        disc(0, 0, 36, ink) +
        disc(0, 0, 32, white) +
        fade(t, disc(0, 0, 32, mint) + line("M-15 0L-4 12L17 -13", ink, 6)),
      scale,
    );
  });
}

export function percentOf(part: number, total: number) {
  const tenths = Math.round((1000 * part) / total);
  const exact = tenths * total === 1000 * part;
  return `${exact ? "=" : "≈"} ${decimal(tenths / 10)}${inSpanish() ? " %" : "%"}`;
}

export function proportion(scene: Proportion, time: number) {
  const { part, total, partLabel, totalLabel } = scene;
  const active = ease(time, 0.26, 0.46);
  const finish = ease(time, 0.7, 0.88);
  const numerator = fitText(`${part} ${partLabel}`, 454, 108, 42);
  const denominator = fitText(`${total} ${totalLabel}`, 454, 108, 42);
  const result = fitText(percentOf(part, total), 411, 101, 72);
  return (
    dotGrid(part, total, time) +
    fade(active, writeText(numerator, 949, 265, ink)) +
    line("M725 339H1173", ink, 5) +
    writeText(denominator, 949, 412, ink) +
    fade(
      finish,
      at(
        949,
        556 + (1 - finish) * 18,
        shape("M-204 -48L211 -56L206 51L-209 56Z", gold) + writeText(result, 0, 0, ink),
      ),
    )
  );
}
