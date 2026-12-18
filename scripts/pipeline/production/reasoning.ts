import { existsSync } from "node:fs";
import { join } from "node:path";
import { z } from "zod";
import type { Course } from "../../../src/pipeline/course/types.ts";
import { anchored } from "../../../src/pipeline/prompts/design-schema.ts";
import type { Reasoning } from "../../../src/pipeline/prompts/instruction-plan.ts";
import { readJsonFile } from "../../../src/pipeline/run/json-file.ts";
import type { InstructionMode } from "./recipe.ts";

const text = z.string().trim().min(1);
const plan = z.object({
  format: z.literal("prerequisite-plan-v1"),
  objectives: z.array(z.object({ label: text, name: text })),
  roots: z.array(z.object({ objective: text, startingPoint: text })),
  edges: z.array(z.object({ objective: text, needs: text, reason: text })),
});
const assignments = z.object({
  status: z.literal("ready"),
  bindings: z.array(z.object({ objective: text, atom: text })),
});
const lineage = z.object({
  format: z.literal("course-lineage-v1"),
  bindings: z.array(z.object({ id: text, atom: text, role: z.string().optional() })),
});
const scope = z.object({ brief: z.object({ goal: text, evidence: text.nullable() }) });

export type ReasoningMap = ReadonlyMap<string, Reasoning>;

export function reasoningFor(course: Course, dir: string, mode: InstructionMode): ReasoningMap {
  const result = new Map<string, Reasoning>();
  if ((mode !== "reasoned" && !anchored(mode)) || !existsSync(join(dir, "01-scope.json")))
    return result;
  const { brief } = scope.parse(readJsonFile(join(dir, "01-scope.json")));
  for (const id of course.topicById.keys())
    result.set(id, {
      ...(anchored(mode) && { opening: "integrated" }),
      goal: brief.goal,
      success: brief.evidence,
      steps: [],
    });
  if (!existsSync(join(dir, "01-prerequisites.json"))) return result;
  return linkSteps(dir, result);
}

function linkSteps(dir: string, result: Map<string, Reasoning>) {
  const graph = plan.parse(readJsonFile(join(dir, "01-prerequisites.json")));
  const { bindings } = assignments.parse(readJsonFile(join(dir, "03-prerequisites.json")));
  const sources = lineage.parse(readJsonFile(join(dir, "04-lineage.json")));
  const names = new Map(graph.objectives.map((o) => [o.label, o.name]));
  const roots = new Map(graph.roots.map((r) => [r.objective, r.startingPoint]));
  const forAtom = new Map(bindings.map((b) => [b.atom, b.objective]));
  const linked = new Set<string>();
  function name(label: string) {
    const value = names.get(label);
    if (!value) throw new Error(`Unknown prerequisite objective ${label}`);
    return value;
  }
  for (const { id, atom, role } of sources.bindings) {
    const label = forAtom.get(atom);
    if (!label || role === "misconception") continue;
    const lesson = result.get(id.split("#")[0] ?? "");
    if (!lesson) continue;
    const needs = graph.edges
      .filter((edge) => edge.objective === label)
      .map((edge) => ({ objective: name(edge.needs), reason: edge.reason }));
    const startingPoint = roots.get(label) ?? null;
    if (!needs.length && !startingPoint) throw new Error(`Missing starting point for ${label}`);
    lesson.steps.push({ source: id, objective: name(label), startingPoint, needs });
    linked.add(label);
  }
  if (bindings.some((b) => !linked.has(b.objective)))
    throw new Error("Prerequisite is missing from the writing sequence");
  return result;
}
