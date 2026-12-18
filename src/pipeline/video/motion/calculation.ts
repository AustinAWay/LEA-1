import { plainMaths } from "../../atoms/notation/latex.ts";
import { recompute } from "../../atoms/notation/recompute.ts";
import { mathsTokens, RELATION } from "../../atoms/notation/tokens.ts";
import { unitName } from "../../atoms/notation/units.ts";
import { inSpanish } from "../../language.ts";
import { positionAt } from "./journey.ts";
import { percentOf } from "./proportion.ts";
import type { Scene } from "./scene-schema.ts";
import type { Clip } from "./timeline.ts";

function decimalPercent(_match: string, number: string) {
  const [integer, decimal] = number.split(".");
  const digits = (integer || "0").padStart(3, "0");
  return `${digits.slice(0, -2)}.${digits.slice(-2)}${decimal ?? ""}`;
}

function numeric(expression: string) {
  const input = inSpanish()
    ? expression.normalize().replace(/(?<![\d.,])(\d+),(\d+)(?![\d.,])/gu, "$1.$2")
    : expression;
  const line = plainMaths(input)
    .replace(/^[\p{L} ]+\s*=\s*(?=.+[=≈])/u, "")
    .replace(/(\d*\.?\d+)\s*%/gu, decimalPercent);
  if (
    !RELATION.test(line) ||
    !/\d/u.test(line) ||
    /==|\d{16}|[^a-zA-Z\d\s.+*/^!=≈<>()-]/u.test(line)
  )
    return null;
  const tokens = mathsTokens(line);
  if (
    tokens.some((word, i) => {
      if (!/^[a-z]/iu.test(word) || ["pi", "sqrt", "abs"].includes(word)) return false;
      return !unitName(word) || !/[\d)]$/u.test(tokens[i - 1] ?? "");
    })
  )
    return null;
  return line;
}

function verifyStep(expression: string, at: string) {
  const line = numeric(expression);
  if (!line) return { expression, status: "review" } as const;
  const result = recompute([line]);
  if (result.kind === "wrong") throw new Error(`${at}: incorrect calculation in ${expression}`);
  if (result.kind === "unreadable") return { expression, status: "review" } as const;
  return { expression, status: "recomputed", normalized: line } as const;
}

function fraction(part: number, total: number) {
  return { part, total, remainder: total - part, percentage: percentOf(part, total) };
}

function calculation(scene: Scene, at: string) {
  const { kind } = scene;
  switch (kind) {
    case "worked":
      return {
        kind,
        steps: scene.steps.map((step, i) => verifyStep(step.expression, `${at} step ${i + 1}`)),
      };
    case "route": {
      const stops = scene.points.map(({ word, position }) => ({ at: word, position }));
      const checkpoints = stops.map((p) => {
        const { at, ...point } = positionAt(stops, p.at);
        return { word: at, ...point };
      });
      return { kind, distanceUnit: scene.unit, checkpoints };
    }
    case "journey":
      return {
        kind,
        timeUnit: scene.timeUnit,
        distanceUnit: scene.distanceUnit,
        checkpoints: scene.stops.map((stop) => positionAt(scene.stops, stop.at)),
      };
    case "proportion":
      return { kind, ...fraction(scene.part, scene.total) };
    case "overlap":
      return {
        kind,
        union: scene.left.total + scene.right.total - scene.shared,
        left: fraction(scene.shared, scene.left.total),
        right: fraction(scene.shared, scene.right.total),
      };
    default:
      return null;
  }
}

export function calculations(clips: readonly Clip[]) {
  return clips.flatMap(({ cell, scene }, i) => {
    const shot = i + 1;
    const result = calculation(scene, `${cell} shot ${shot}`);
    return result ? [{ shot, ...result }] : [];
  });
}
