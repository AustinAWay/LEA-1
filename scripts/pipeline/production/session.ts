import { AsyncLocalStorage } from "node:async_hooks";
import { randomUUID } from "node:crypto";
import { type AtomDeps, atomDeps } from "../../../src/pipeline/atoms/deps.ts";
import type { CostEvent } from "../../../src/pipeline/cost/cost-event.ts";
import { captureAnswers } from "../../../src/pipeline/model/capture.ts";
import { serializeRecording } from "../../../src/pipeline/model/recording-file.ts";
import type { ModelRunner } from "../../../src/pipeline/model/types.ts";
import { type ModelFor, modelChoiceFrom } from "../../../src/pipeline/models.ts";
import { instructionRunner } from "../../../src/pipeline/prompts/instruction-language.ts";
import { captureWeb, serializeWebRecording } from "../../../src/pipeline/research/fixtures/web.ts";
import type { ToolLayer } from "../../../src/pipeline/tools/layer.ts";
import type { directMotion } from "../../../src/pipeline/video/motion/director.ts";
import type { ProductionArgs } from "./args.ts";
import { agentSession, sessionModel } from "./exchange.ts";
import type { Reuse } from "./reuse.ts";
import { sourceLibrary } from "./source-library.ts";
import type { Attempt } from "./workspace.ts";

export function sessionCost(event: CostEvent, model: string): CostEvent {
  return { ...event, model, answeredModel: null, vendor: null, priced: false, usd: null };
}

export function sessionTransfer<T extends { solverModel: string; graderModel?: string }>(item: T) {
  return {
    ...item,
    solverModel: "session/questionSolver",
    ...(item.graderModel && { graderModel: "session/freeResponseGrader" }),
  };
}

export const sessionReviewers = {
  madeBy: null,
  checkedBy: null,
  checkerModel: "session/scriptAccuracyJudge",
} as const;

export function sessionReviews(reviews: Awaited<ReturnType<typeof directMotion>>["reviews"]) {
  return reviews.map((review) => ({
    ...review,
    attempts: review.attempts.map((attempt) => ({
      ...attempt,
      ...sessionReviewers,
      writerModel: "session/scriptWriter",
    })),
  }));
}

async function noResearch(): Promise<never> {
  throw new Error("Research in a session requires --sources");
}

function sessionLayer(
  base: ToolLayer,
  modelFor: ModelFor,
  ids: AsyncLocalStorage<string>,
): ToolLayer {
  return {
    ...base,
    call(request, send, record) {
      if (request.service !== "chat" || !request.agent) return base.call(request, send, record);
      const model = modelFor(request.agent);
      return ids.run(randomUUID(), () =>
        base.call({ ...request, singleAttempt: true }, send, (event) =>
          record(sessionCost(event, model)),
        ),
      );
    },
  };
}

export function sessionWriter({ runner, choice }: Pick<AtomDeps, "runner" | "choice">) {
  const route = modelChoiceFrom(choice);
  const call: ModelRunner = async (request) => {
    const answer = await runner({ ...request, model: route(request.agent) });
    return { ...answer, model: sessionModel(request.agent) };
  };
  return { driver: "session" as const, model: sessionModel, call };
}

export function productionSession(args: ProductionArgs, run: Attempt, reuse?: Reuse) {
  const library = args.sources
    ? sourceLibrary(args.sources)
    : { search: noResearch, readPage: noResearch };
  const web = captureWeb(library.search, library.readPage);
  const ids = new AsyncLocalStorage<string>();
  const newRequestId = () => ids.getStore() ?? randomUUID();
  const session = agentSession(run, reuse, newRequestId);
  const capture = captureAnswers(async (request) => {
    const answer = await session.call({ ...request, model: session.model(request.agent) });
    return { ...answer, model: request.model };
  });
  const runner = instructionRunner(capture.runner);
  const models = atomDeps({ driver: "recorded", runner, unknownPrice: "record" }, { newRequestId });
  const layer = sessionLayer(models.layer, session.model, ids);
  const save = () => {
    session.save();
    run.output.writeText(
      "recordings/model.recording.json",
      serializeRecording(capture.recording()),
    );
    run.output.writeText("recordings/web.recording.json", serializeWebRecording(web.recording()));
    run.output.write("recordings/recording.json", {
      format: "goal-recording-v1",
      language: args.language,
      goal: args.input.goal,
      driver: "session",
      prerequisites: args.depth.prerequisites,
      standIn: true,
    });
    run.include("recordings");
  };
  return {
    deps: { ...models, layer, search: web.search, readPage: web.readPage },
    writer: sessionWriter(models),
    webRecording: web.recording,
    save,
  };
}
