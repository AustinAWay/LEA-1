import { topicOf } from "../course/cells.ts";
import type { Cell, Course } from "../course/types.ts";
import { assignedFacts } from "./assessment/teaching-sources.ts";
import { anchored, type DesignMode } from "./design-schema.ts";
import type { InstructionPlan } from "./instruction-plan.ts";
import { writerTypeOf } from "./topic-type.ts";

export function withApplications(
  course: Course,
  cell: Cell,
  mode: DesignMode,
  plan: InstructionPlan,
): InstructionPlan {
  if ((mode !== "generalized" && mode !== "reasoned" && !anchored(mode)) || cell.kind !== "topic")
    return plan;
  const topic = topicOf(course, cell.id);
  const targets = new Set(
    assignedFacts(topic, writerTypeOf(topic), 1).map((fact) => fact.statement),
  );
  targets.delete(topic.example?.label ?? "");
  targets.delete(topic.example?.why ?? "");
  const applicationIds = plan.objectives.filter((o) => targets.has(o.statement)).map((o) => o.id);
  return applicationIds.length ? { ...plan, applicationIds } : plan;
}
