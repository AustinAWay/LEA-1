import { tram } from "./illustration-travel.ts";
import { decimal, fitLine, fitText, writeText } from "./layout.ts";
import {
  at,
  coral,
  disc,
  fade,
  gold,
  ink,
  line,
  mint,
  phase,
  repeat,
  shape,
} from "./motion-theme.ts";
import type { Scene } from "./scene-schema.ts";

type Journey = Extract<Scene, { kind: "journey" }>;
type Stop = Journey["stops"][number];

export function positionAt(stops: readonly Stop[], elapsed: number) {
  const start = stops[0];
  if (!start || !Number.isFinite(elapsed))
    throw new RangeError("A route and a finite time are required");
  let last = start,
    distance = 0;
  for (const next of stops.slice(1)) {
    if (elapsed <= last.at) break;
    const at = Math.min(next.at, elapsed);
    const fraction = (at - last.at) / (next.at - last.at);
    const position = last.position + (next.position - last.position) * fraction;
    distance += Math.abs(position - last.position);
    last = { at, position };
    if (at < next.at) break;
  }
  return { ...last, distance, displacement: last.position - start.position };
}

function scales(stops: readonly Stop[]) {
  const last = stops.at(-1);
  if (!last?.at) throw new Error("A journey needs a final time");
  const positions = stops.map((s) => s.position);
  const low = Math.min(...positions),
    high = Math.max(...positions);
  const unit = (value: number) => (low === high ? 0.5 : (value - low) / (high - low));
  return {
    low,
    high,
    length: last.at,
    x: (t: number) => 138 + (644 * t) / last.at,
    y: (p: number) => 465 - 223 * unit(p),
    rail: (p: number) => 151 + 978 * unit(p),
  };
}

type Scale = ReturnType<typeof scales>;
function ticks(values: readonly number[], scale: (n: number) => number, gap: number) {
  const sorted = [...new Set(values)].sort((a, b) => a - b);
  const last = sorted.at(-1);
  if (last === undefined) return [];
  const out: number[] = [];
  for (const n of sorted) {
    const prior = out.at(-1);
    if (
      n === last ||
      prior === undefined ||
      (Math.abs(scale(n) - scale(prior)) >= gap && Math.abs(scale(n) - scale(last)) >= gap)
    )
      out.push(n);
  }
  return out;
}

function axes(s: Journey, map: Scale) {
  const ys = s.stops.map((t) => t.position);
  if (map.low < 0 && map.high > 0) ys.push(0);
  const horizontal = ticks(ys, map.y, 40)
    .map((n) => {
      const y = map.y(n);
      return (
        line(`M128 ${y}H782`, n === 0 ? ink : "#cfc8b8", n === 0 ? 3 : 2) +
        writeText(fitLine(String(n), 88, 25), 109, y, ink, "end")
      );
    })
    .join("");
  const vertical = ticks(
    s.stops.map((t) => t.at),
    map.x,
    108,
  )
    .map((n) => {
      const x = map.x(n);
      return (
        fade(0.19, `<g stroke-dasharray="4 9">${line(`M${x} 234V477`, ink, 2)}</g>`) +
        writeText(fitLine(`${n} ${s.timeUnit}`, 100, 24), x, 508, ink)
      );
    })
    .join("");
  return (
    horizontal +
    vertical +
    line("M138 223V480", ink, 4) +
    writeText(fitLine(`${s.positionLabel} (${s.distanceUnit})`, 620, 28), 138, 194, ink, "start")
  );
}

function chart(s: Journey, map: Scale, point: Stop) {
  const shown = s.stops.filter((p) => p.at <= point.at);
  const cx = map.x(point.at),
    cy = map.y(point.position);
  const path = [...shown, point]
    .map((p, i) => `${i ? "L" : "M"}${map.x(p.at)} ${map.y(p.position)}`)
    .join("");
  return (
    axes(s, map) +
    line(`M${cx} ${cy}V478`, coral, 3) +
    line(path, ink, 11) +
    line(path, mint, 6) +
    shown.map((p) => disc(map.x(p.at), map.y(p.position), 8, ink)).join("") +
    disc(cx, cy, 17, ink) +
    disc(cx, cy, 12, gold)
  );
}

function railway(s: Journey, map: Scale, point: Stop) {
  const start = s.stops[0];
  if (!start) throw new Error("Missing initial position");
  const x = map.rail(point.position),
    origin = map.rail(start.position);
  const markers = [...new Set([map.low, start.position, map.high])];
  return (
    repeat(47, (i) => line(`M${67 + i * 25} 640v7`, ink, 7)) +
    line("M58 635H1222", ink, 5) +
    ticks(markers, map.rail, 135)
      .map((n) => writeText(fitLine(`${n} ${s.distanceUnit}`, 130, 25), map.rail(n), 680, ink))
      .join("") +
    tram(x, 621, x - origin)
  );
}

function counter(
  label: string,
  value: number,
  y: number,
  unit: string,
  color: string,
  changing: boolean,
) {
  const n = Math.round(value * 10) / 10;
  const exact = !changing && Math.abs(value - n) < 1e-9;
  const display = `${exact ? "" : "≈ "}${decimal(n)} ${unit}`;
  return at(
    1039,
    y,
    writeText(fitText(label, 358, 72, 31), 0, -49, ink) +
      shape("M-166 -1L159 -6L165 78L-161 84Z", color) +
      writeText(fitLine(display, 294, 57), 0, 39, ink),
  );
}

export function journeyPoint(s: Journey, progress: number) {
  const end = s.stops.at(-1);
  if (!end?.at) throw new Error("A journey needs a final time");
  return positionAt(s.stops, end.at * phase(progress, 0.04, 0.84));
}

export function journey(s: Journey, time: number) {
  const map = scales(s.stops);
  const point = journeyPoint(s, time);
  const stop = s.stops.findIndex((p) => p.at >= point.at);
  const current = s.stops[stop];
  const previous = s.stops[stop - 1];
  const running = point.at > 0 && point.at < map.length;
  const changing = running && current?.position !== previous?.position;
  const distance = () =>
    counter(s.distanceLabel, point.distance, 264, s.distanceUnit, gold, changing);
  const elapsed = () => counter(s.timeLabel, point.at, 264, s.timeUnit, gold, running);
  const position = () =>
    counter(s.positionLabel, point.position, 440, s.distanceUnit, mint, changing);
  const displacement = () =>
    counter(s.displacementLabel, point.displacement, 440, s.distanceUnit, mint, changing);
  const first = s.readout === "totals" || s.readout === "distance" ? distance() : elapsed();
  const last = s.readout === "totals" || s.readout === "displacement" ? displacement() : position();
  const readout = first + last;
  return chart(s, map, point) + readout + railway(s, map, point);
}
