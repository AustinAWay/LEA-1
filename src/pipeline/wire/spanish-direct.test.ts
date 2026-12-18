import { expect, it } from "vitest";
import { topicOf } from "../course/cells.ts";
import { parseDraft } from "../gates/index.ts";
import { passingReply } from "../judges/judge-replies.ts";
import { withContentLanguage } from "../language.ts";
import { fakeLlm } from "../llm/fake-llm.ts";
import { MODEL_CHOICE, modelChoiceFrom } from "../models.ts";
import { instructionRunner } from "../prompts/instruction-language.ts";
import { instructionPlan } from "../prompts/instruction-plan.ts";
import { fixtureCourse } from "../run/fixture-course.ts";
import { cellPortsFor } from "./cell-ports.ts";

const cell = { kind: "topic", id: "T-1.A::alpha" } as const;
const paragraphs = [
  "La distancia mide el largo de un camino.",
  "Ana da dos pasos de ida y dos de vuelta. Recorre cuatro pasos porque se suman la ida y la vuelta.",
  "La distancia suma cada tramo, incluso si se vuelve al punto de partida.",
] as const;
const script = paragraphs.join("\n\n");
const draft = (text: string) => parseDraft(`${text}\n<!-- lea-cases {"examples":["Ana"]} -->`);

function spanishReview() {
  const fixture = fixtureCourse();
  const topic = topicOf(fixture, cell.id);
  topic.term = "Distancia";
  topic.definition = paragraphs[0];
  topic.example = { label: "Ana", why: "Dos pasos de ida y dos de vuelta suman cuatro pasos." };
  topic.closing = { mode: "bound", scopeLimit: paragraphs[2] };
  topic.atoms = [topic.definition];
  const course = fixtureCourse(fixture.file);
  const plan = instructionPlan(course, cell);
  const verdict = { pass: true, reason: "Cuenta la ida y la vuelta." };
  plan.modeling = "declarative";
  plan.design = {
    learnerCan: "Sumar tramos.",
    bigIdea: "Cada tramo cuenta.",
    selection: {
      primary: plan.objectives[0]?.id ?? "",
      support: [],
      example: null,
      objective: "Medir el camino.",
      meaning: "Se suman los tramos.",
      rationale: "La vuelta también cuenta.",
    },
    demonstration: {
      kind: "assigned",
      ...topic.example,
      sourceIds: plan.steps[1]?.objectiveIds ?? [],
      setup: "Ana da dos pasos de ida y dos de vuelta.",
      task: "Medir el camino.",
      action: "Sumar los pasos de ambos tramos.",
      result: "Cuatro pasos.",
      distinction: paragraphs[2],
      review: { support: verdict, reasoning: verdict, clarity: verdict, distinction: verdict },
    },
    steps: plan.steps.map(({ paragraph, objectiveIds, move }) => ({
      paragraph,
      sourceIds: objectiveIds,
      purpose: move,
      explain: "Sumar cada tramo.",
    })),
  };
  const fake = fakeLlm((request) => {
    if (request.label === "clarity review")
      return JSON.stringify({
        example: "Ana suma los pasos en ambas direcciones.",
        checks: paragraphs.map((evidence, i) => ({ paragraph: i + 1, evidence, ...verdict })),
        transfer: {
          change: "Ana da un paso de vuelta.",
          prediction: "Suma tres pasos en total.",
          basis: "La distancia suma cada tramo",
        },
      });
    if (request.label.startsWith("instruction review"))
      return JSON.stringify({
        ...(request.label === "instruction review (instruction)" && {
          demonstration: { evidence: paragraphs[1], ...verdict },
          distinction: { evidence: paragraphs[2], ...verdict },
        }),
        checks: plan.objectives.map(({ id }) => {
          const step = plan.steps.findIndex((s) => s.objectiveIds.includes(id));
          return { id, evidence: paragraphs[step], ...verdict };
        }),
      });
    return passingReply(request);
  });
  const ports = cellPortsFor({
    course,
    cell,
    llm: instructionRunner(fake.llm),
    prompt: { system: "", user: "", directInstruction: true, instructionPlan: plan },
    modelFor: modelChoiceFrom(MODEL_CHOICE),
    injectedDraft: null,
    signal: new AbortController().signal,
  });
  return { ports, requests: fake.requests };
}

const check = {
  writer: "anthropic",
  checkerModel: MODEL_CHOICE.scriptAccuracyJudge.model,
} as const;

it("reviews a Spanish direct lesson through coverage, the blind listener and depth", async () => {
  await withContentLanguage("es", async () => {
    const { ports, requests } = spanishReview();
    const spoken = draft(script);
    expect((await ports.coverage?.(spoken))?.pass).toBe(true);
    const { gates } = await ports.paidGates(spoken, check);
    expect(gates.filter((g) => !g.pass && ports.isBlocking(g))).toEqual([]);
    const names = gates.map((g) => g.gate);
    expect(names).toEqual(
      expect.arrayContaining([
        "readingLevel",
        "directInstruction",
        "demonstration",
        "spanishLanguage",
        "spanishReadability",
      ]),
    );
    expect(names).not.toContain("spanishRetrieval");
    expect(requests.map((r) => r.label)).toEqual([
      "instruction review (coverage)",
      "verify narrated claims",
      "weigh interacting ideas",
      "check case alignment",
      "check teaching moves (topic)",
      "clarity review",
      "instruction review (instruction)",
      "instruction review (relevance)",
      "instruction review (depth)",
    ]);
    expect(requests.every((r) => r.system.includes("es-419"))).toBe(true);
  });
});

it("retains both native Spanish validation and restrictions on direct examples", () => {
  withContentLanguage("es", () => {
    const { ports } = spanishReview();
    const failures = (text: string) =>
      ports
        .deterministicGates(draft(text))
        .filter((g) => !g.pass && ports.isBlocking(g))
        .map((g) => g.gate);
    expect(failures(script.replace("Ana da", "She is on the way home. Ana da"))).toContain(
      "spanishLanguage",
    );
    expect(failures(script.replace("Ana da", "Imagina que Ana da"))).toContain("directInstruction");
    expect(failures(script.replace("cuatro", "ocho"))).toContain("demonstration");
  });
});

it("stops on English narration before paying for a working memory review", async () => {
  await withContentLanguage("es", async () => {
    const { ports, requests } = spanishReview();
    const english = draft(script.replace(paragraphs[0], "This is the length of your path."));
    const { gates } = await ports.paidGates(english, check);
    expect(gates.at(-1)).toMatchObject({ gate: "spanishLanguage", pass: false });
    expect(requests.map((r) => r.label)).toEqual(["verify narrated claims"]);
  });
});
