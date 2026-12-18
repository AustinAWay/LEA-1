import { expect, it } from "vitest";
import { miniCourse } from "../course/fixtures/mini-course.ts";
import { inSpanish, withContentLanguage } from "../language.ts";
import { fakeLlm } from "../llm/fake-llm.ts";
import { requestKey } from "../model/request-key.ts";
import type { ModelRequest } from "../model/types.ts";
import { instructionRunner, instructionSystem } from "./instruction-language.ts";
import { writerPromptFor } from "./writer-prompt.ts";

it("separates concurrent lesson languages and restores the caller after a failure", async () => {
  const results = await Promise.all(
    ["es", "en", "es"].map((lang) =>
      withContentLanguage(lang === "es" ? "es" : "en", async () => {
        await Promise.resolve();
        const nested = withContentLanguage("en", inSpanish);
        return [nested, inSpanish()];
      }),
    ),
  );
  expect(results).toEqual([
    [false, true],
    [false, false],
    [false, true],
  ]);
  expect(() =>
    withContentLanguage("es", () => {
      throw new Error("stop");
    }),
  ).toThrow("stop");
  expect(inSpanish()).toBe(false);
});

it("delivers the exact prepared Spanish prompt to the writer and binds the language to replay", async () => {
  const course = miniCourse();
  const topic = { id: "MINI-silence::rest-symbol", kind: "topic" } as const;
  const pair = () => writerPromptFor(course, topic, "short-video");
  const input: ModelRequest = {
    ...pair(),
    model: "recorded",
    maxTokens: 4000,
    label: "test",
    agent: "scriptWriter",
  };
  const seen: ModelRequest[] = [];
  const { llm } = fakeLlm((request) => {
    seen.push(request);
    return "done";
  });
  await withContentLanguage("es", async () => {
    const prepared = pair();
    expect(prepared.system).toContain("es-419");
    expect(prepared.user).toMatch(/pregunta/);
    expect(prepared.user).toContain("ordinary Spanish");
    expect(prepared.user).not.toContain("ordinary English");
    expect(prepared.user).toContain("Rest symbol");
    await instructionRunner(llm)({ ...input, ...prepared });
    expect(seen[0]).toMatchObject(prepared);
    expect(requestKey(input)).not.toBe(requestKey({ ...input, ...prepared }));
  });
  expect(instructionRunner(llm)).toBe(llm);
  expect(pair().system).toBe(input.system);
  expect(pair().user).toContain("ordinary English");
});

it("retains source wording and separates motion, assessment and atom instructions", () => {
  withContentLanguage("es", () => {
    expect(instructionSystem("atomExtractor", "atoms")).toContain("idioma original");
    expect(instructionSystem("scriptWriter", "plan", "plan_shots")).toContain("texto visible");
    expect(instructionSystem("scriptAccuracyJudge", "check", "check_shots")).toContain(
      "reparar los rótulos",
    );
    expect(instructionSystem("questionWriter", "questions")).toContain("pistas gramaticales");
    expect(instructionSystem("surgicalEditor", "fix")).toContain("oído");
  });
});
