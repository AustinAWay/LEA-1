import { positionAt } from "./journey.ts";
import { decimal, fitLine, fitText, writeText } from "./layout.ts";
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
import { railway } from "./route-art.ts";
import type { Scene } from "./scene-schema.ts";

type Route = Extract<Scene, { kind: "route" }>;

function sample(s: Route, progress: number, stops: readonly number[]) {
  if (!Number.isFinite(progress) || stops.length !== s.points.length) {
    throw new RangeError("routePoint needs finite progress and one cue per point");
  }
  const cues = s.points.map(({ position }, i) => {
    const at = stops[i];
    if (
      at === undefined ||
      !Number.isFinite(at) ||
      at < 0 ||
      at > 1 ||
      at <= (stops[i - 1] ?? -1)
    ) {
      throw new RangeError("routePoint needs increasing cue fractions in [0, 1]");
    }
    return { at, position };
  });
  const index = cues.findLastIndex((p) => p.at <= progress);
  const from = cues[index];
  const to = cues[index + 1];
  const fraction =
    from && to
      ? Math.min(to.at, from.at + (to.at - from.at) * ease(progress, from.at, to.at))
      : progress;
  const { position, distance, displacement } = positionAt(cues, fraction);
  const step =
    from && to
      ? Math.sign(to.position - from.position) *
        Math.min(Math.abs(position - from.position), Math.abs(to.position - position))
      : 0;
  return { point: { position, distance, displacement }, step };
}

export function routePoint(s: Route, progress: number, stops: readonly number[]) {
  return sample(s, progress, stops).point;
}

function scale(positions: number[]) {
  const low = Math.min(...positions),
    high = Math.max(...positions);
  const span = high - low;
  const pixels = span ? 930 / span : 0;
  return {
    low,
    high,
    pixels,
    x: (n: number) => 640 + (n - (low + high) / 2) * pixels,
  };
}

type Scale = ReturnType<typeof scale>;

function ticks(positions: number[], map: Scale) {
  const { low, high } = map;
  if (low === high) return [low];
  const step = 10 ** Math.floor(Math.log10((high - low) / 7));
  const gap = Math.max(1, ([1, 2, 5].find((n) => n * step * map.pixels >= 100) ?? 10) * step);
  const labels = [low, high];
  const add = (n: number, spacing: number) => {
    if (n > low && n < high && labels.every((p) => Math.abs(map.x(p) - map.x(n)) >= spacing))
      labels.push(n);
  };
  const clearance = Math.max(52, ...positions.map((p) => fitLine(String(p), 90, 27).width + 18));
  for (const n of [0, ...positions]) add(n, clearance);
  for (let i = Math.ceil(low / gap); i * gap < high; i++) add(i * gap, Math.max(clearance, 86));
  return labels;
}

function axis(positions: number[], map: Scale, unit: string) {
  return (
    line("M100 480H1147", ink, 4) +
    shape("M1140 470L1160 480L1140 490Z", ink) +
    writeText(fitLine(unit, 86, 25), 1174, 480, ink, "start") +
    ticks(positions, map)
      .map(
        (n) =>
          line(`M${map.x(n)} 473v14`, ink, 4) +
          writeText(fitLine(String(n), 90, 27), map.x(n), 518, ink),
      )
      .join("")
  );
}

function segment(span: number, length: number) {
  const track = `M0 0H${length}`;
  const arrows = Math.max(1, Math.round(span / 146));
  return (
    line(track, ink, 15) +
    line(track, gold, 10) +
    repeat(arrows, (i) => {
      const x = ((i + 0.5) * span) / arrows;
      return fade(ease(length - x, 6, 16), at(x, 0, line("M-3-4L2 0L-3 4", ink, 3.5)));
    })
  );
}

function trail(positions: number[], map: Scale, distance: number) {
  const moved = positions.filter((p, i) => p !== positions[i - 1]);
  const ends = moved.filter((p, i) => {
    const a = moved[i - 1],
      b = moved[i + 1];
    return a === undefined || b === undefined || (p - a) * (b - p) < 0;
  });
  const lanes = ends.length - 1;
  const gap = Math.min(30, 72 / Math.max(1, lanes - 1));
  let remaining = distance;
  return repeat(lanes, (i) => {
    const from = ends[i],
      to = ends[i + 1];
    if (from === undefined || to === undefined || remaining <= 0) return "";
    const span = Math.abs(to - from);
    const length = Math.min(remaining, span) * map.pixels;
    remaining -= span;
    const y = 420 + gap * (i - (lanes - 1) / 2);
    const path = segment(span * map.pixels, length);
    return at(
      map.x(from),
      y,
      fade(ease(length, 0, 18), `<g transform="scale(${Math.sign(to - from)} 1)">${path}</g>`),
    );
  });
}

function counter(
  x: number,
  label: string,
  n: number,
  unit: string,
  color: string,
  moving: boolean,
) {
  const rounded = Math.round(n * 10) / 10;
  const value = moving ? `≈ ${decimal(rounded, 1)}` : decimal(n);
  return at(
    x,
    639,
    writeText(fitText(label, 456, 62, 34), 0, -71, ink) +
      shape("M-184-36L185-43L181 36L-180 42Z", color) +
      writeText(fitLine(`${value} ${unit}`, 338, 58), 0, 0, ink),
  );
}

export function route(s: Route, progress: number, stops: readonly number[]) {
  const {
    point: { position, distance, displacement },
    step,
  } = sample(s, progress, stops);
  const positions = s.points.map((p) => p.position);
  const map = scale(positions);
  const x = map.x(position);
  const offset = s.readout === "both" ? 254 : 0;
  return (
    railway(s.actor, x, displacement * map.pixels, distance * map.pixels, step * map.pixels) +
    axis(positions, map, s.unit) +
    line(`M${x} 362V480`, ink, 8) +
    line(`M${x} 362V480`, mint, 4) +
    trail(positions, map, distance) +
    disc(x, 480, 15, ink) +
    disc(x, 480, 10, mint) +
    disc(x, 480, 4, white) +
    (s.readout === "position"
      ? ""
      : counter(640 - offset, s.distanceLabel, distance, s.unit, gold, step !== 0)) +
    (s.readout === "distance"
      ? ""
      : counter(640 + offset, s.positionLabel, position, s.unit, mint, step !== 0))
  );
}
