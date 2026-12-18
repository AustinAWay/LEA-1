import { decimal, fitLine, fitText, writeText } from "./layout.ts";
import {
  at,
  blue,
  coral,
  disc,
  ease,
  fade,
  gold,
  ink,
  line,
  mint,
  phase,
  shade,
  shape,
  violet,
  white,
} from "./motion-theme.ts";
import type { Scene } from "./scene-schema.ts";

function bar(width: number, height: number, fill: string) {
  if (width === 0) return "";
  const box = `M0 0H${width}V${height}H0Z`;
  const rim = Math.min(4, width / 2);
  return at(
    0,
    -height / 2,
    shape(box, ink) +
      shape(`M0 ${rim}H${width - rim}V${height - rim}H0Z`, fill) +
      shape(`M0 ${height * 0.7}H${width}V${height}H0Z`, shade) +
      fade(0.36, shape(`M0 4H${width - rim}V${height * 0.2}H0Z`, white)),
  );
}

const colors = [mint, coral, violet, blue];

export function quantities(scene: Extract<Scene, { kind: "quantities" }>, time: number) {
  const { items, unit } = scene;
  const n = items.length;
  const gap = 473 / n;
  const maximum = Math.max(...items.map(({ value }) => value));
  const units = fitLine(unit, 384, 24, false);
  const labels = items.map(({ value, label }) => ({
    value,
    label,
    amount: fitLine(decimal(value), 384, 42),
  }));
  const column = Math.max(212, units.width, ...labels.map(({ amount }) => amount.width)) + 36;
  const middle = 1224 - column / 2;
  const end = 1210 - column;
  const scale = (end - 366) * (0.28 + 0.72 * ease(time, 0, 0.63));
  const rows = labels
    .map(({ value, label, amount }, index) => {
      const beat = n * time - index;
      const width = maximum ? scale * (value / maximum) : 0;
      const focus = ease(beat, -0.25, 0.14) * (index === n - 1 ? 1 : 1 - ease(beat, 0.74, 1.12));
      const caption = fitText(label, 284, 96, 31);
      const guide = `<g opacity="0.3" stroke-dasharray="1 10">${line(`M366 0H${end}`, ink, 3)}</g>`;
      const half = Math.max(46, amount.width / 2 + 15);
      const valueMarker = at(
        middle,
        -16,
        shape(`M-${half} -30L${half - 5} -34L${half} 28L-${half - 3} 31Z`, gold),
      );
      return at(
        0,
        186 + (index + 0.5) * gap,
        writeText(caption, 337, 0, ink, "end") +
          guide +
          at(366, 0, bar(width, Math.min(89, gap * 0.5), colors[index] ?? blue)) +
          fade(focus, valueMarker) +
          writeText(amount, middle, -15, ink) +
          writeText(units, middle, 28, ink),
      );
    })
    .join("");
  return rows + line("M366 191V655", ink, 5);
}

function swipe(width: number, height: number, time: number) {
  const extent = (width + 29) * ease(time, -0.18, 0.48);
  return at(0, -height / 2, shape(`M0 3L${extent} -3l-6 ${height}L5 ${height + 2}Z`, gold));
}

export function worked(scene: Extract<Scene, { kind: "worked" }>, time: number) {
  const n = scene.steps.length;
  const gap = 486 / n;
  const top = 171 + gap / 2;
  const end = top + gap * (n - 1);
  const progress = phase((time * n - 0.45) / (n - 1));
  const rail =
    line(`M94 ${top}V${end}`, "#c7c7bc", 5) +
    line(`M94 ${top}V${top + progress * (end - top)}`, ink, 5);
  return (
    rail +
    scene.steps
      .map(({ expression, reason }, i) => {
        const y = top + i * gap;
        const beat = time * n - i;
        const shown = i === 0 ? 1 : ease(beat, -0.13, 0.12);
        const focus = shown * (i === n - 1 ? 1 : 1 - ease(beat, 0.74, 1.08));
        const inline = fitLine(expression, 481, 57);
        const math = inline.size >= 26 ? inline : fitText(expression, 481, gap * 0.73, 43);
        const why = fitText(reason, 508, gap * 0.75, 32, false);
        return (
          disc(94, y, 10, "#c7c7bc") +
          fade(
            shown,
            disc(94, y, 14 + 7 * focus, ink) +
              disc(94, y, 8 + 4 * focus, mint) +
              fade(focus, at(135, y, swipe(math.width, math.height + 9, beat))) +
              writeText(math, 150, y, ink, "start") +
              fade(
                ease(beat, 0.12, 0.49),
                line(`M653 ${y - 21}v42`, coral, 5) + writeText(why, 694, y, ink, "start"),
              ),
          )
        );
      })
      .join("")
  );
}
