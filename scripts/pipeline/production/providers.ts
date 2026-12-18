import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { claudeHost, env } from "../../../src/framework/env.ts";
import { atomDeps } from "../../../src/pipeline/atoms/deps.ts";
import {
  parseEmbeddingRecording,
  savedEmbeddingsFirst,
} from "../../../src/pipeline/model/embeddings-recording.ts";
import { instructionRunner } from "../../../src/pipeline/prompts/instruction-language.ts";
import { savedWeb } from "../../../src/pipeline/research/fixtures/capture-cache.ts";
import { recordedWeb } from "../../../src/pipeline/research/fixtures/web.ts";
import type { ResearchDeps } from "../../../src/pipeline/research/session.ts";
import type { ToolLayer } from "../../../src/pipeline/tools/layer.ts";
import {
  chooseModelDriver,
  modelSettingsFrom,
} from "../../../src/server/providers/model-source.ts";
import { goalDeps } from "../goal-run.ts";
import type { ProductionArgs } from "./args.ts";
import { sessionSource } from "./recipe.ts";
import { sessionCost, sessionWriter } from "./session.ts";
import type { Attempt } from "./workspace.ts";

function playback(dir: string) {
  const settings = modelSettingsFrom(env, claudeHost, undefined);
  const driver = chooseModelDriver({
    ...settings,
    driver: "recorded",
    recordingPath: join(dir, "model.recording.json"),
    content: false,
  })();
  const models = atomDeps(driver);
  const recording = savedWeb(join(dir, "web.recording.json"));
  const web = recordedWeb(recording);
  const embeddings = join(dir, "embeddings.recording.json");
  const embedder = existsSync(embeddings)
    ? savedEmbeddingsFirst(parseEmbeddingRecording(readFileSync(embeddings, "utf8")), null)
    : models.embedder;
  const deps: ResearchDeps = { ...models, embedder, search: web.search, readPage: web.readPage };
  return { driver, deps, save: () => undefined, webRecording: () => recording };
}

function live(args: ProductionArgs, run: Attempt) {
  if (env.MODEL_DRIVER === "recorded" || env.FAKE_PROVIDER_PROFILE === "content")
    throw new Error(
      "Live production needs an enabled model driver. Supply --replay <directory> for local recordings.",
    );
  const dir = join(run.dir, "recordings");
  const result = goalDeps(dir, args.input.goal ?? "", run.output.log, args.depth.prerequisites);
  return {
    ...result,
    save: () => {
      result.save();
      run.include("recordings");
    },
  };
}

export function productionProviders(args: ProductionArgs, run: Attempt) {
  const source = args.replay ? playback(args.replay) : live(args, run);
  const base = source.deps.layer;
  const layer: ToolLayer = {
    driver: base.driver,
    breakerState: base.breakerState,
    gate: base.gate,
    call: (call, send, record) =>
      base.call(call, send, (event) => {
        const reported =
          args.sessionAuthored && call.service === "chat" && call.agent
            ? sessionCost(event, `session/${call.agent}`)
            : event;
        run.record(reported);
        return record(reported);
      }),
  };
  run.output.log(`providers: ${args.replay ? "offline replay" : source.driver.driver}`);
  const recordedSession = !!args.replay && sessionSource(args);
  run.output.write("provider.json", {
    driver: source.driver.driver,
    ...(recordedSession && { recordedSource: "session" }),
    mode: args.replay ? "replay" : "live",
    standIn: source.driver.driver !== "gateway" || env.AI_GATEWAY_BASE_URL !== undefined,
  });
  const deps = { ...source.deps, runner: instructionRunner(source.deps.runner), layer };
  return {
    ...source,
    deps,
    ...(recordedSession && { writer: sessionWriter(deps) }),
  };
}
