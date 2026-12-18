import { expect, it } from "vitest";
import { scriptedDeps } from "../../atoms/fixtures/scripted.ts";
import { withContentLanguage } from "../../language.ts";
import { webVtt } from "./captions.ts";
import { directMotion } from "./director.ts";
import { cell } from "./fixtures.test-support.ts";
import { locatePractice } from "./practice.ts";
import { renderScene } from "./scene.ts";
import { simpleStoryboard } from "./simple.ts";
import { compileStoryboard, motionBrief } from "./storyboard.ts";
import { bindNarration, frameAt } from "./timeline.ts";

const statement = "Sumar es juntar cantidades.";
const topic = { ...cell, term: "Suma", unitTitle: "Aritmética", definition: statement };
const fact = { id: "first#1", statement };
const prompt = { cue: "¿Cuánto suman 2 y 3?", answer: "5." };
const question = "¿Cuánto suman dos y tres?";
const answer = "cinco.";
const words = [statement, question, answer]
  .join(" ")
  .split(" ")
  .map((w, i) => ({
    w,
    s: i * 0.5,
    e: i * 0.5 + 0.4,
  }));
const script = [statement, prompt.cue, prompt.answer].join(" ");
const n = bindNarration(topic, script, [fact], { words, duration: 5 });

it("keeps a source's original English definition out of an uncredited Spanish title frame", () => {
  const definition = "Addition combines quantities.";
  const source = { ...fact, statement: definition };
  const take = bindNarration({ ...topic, definition }, script, [source], { words, duration: 5 });
  const opening = () => simpleStoryboard([take], new Map()).parts[0]?.shots[0];
  expect(withContentLanguage("es", opening)).toMatchObject({
    atoms: [],
    scene: { text: "Suma" },
  });
  expect(opening()).toMatchObject({ atoms: [1], scene: { text: definition } });
});

it("finds a Spanish practice turn across a canonical accent change without accepting another answer", () => {
  withContentLanguage("es", () => {
    expect(locatePractice(n, { cue: prompt.cue.normalize("NFD"), answer: "5." }, [])).toEqual({
      cue: 5,
      reveal: 10,
    });
    expect(() => locatePractice(n, { ...prompt, answer: "6." }, [])).toThrow(/missing/);
  });
});

it.each(["simple", "detailed"] as const)(
  "keeps Spanish %s video and captions synchronized through the thinking pause",
  async (style) => {
    await withContentLanguage("es", async () => {
      const practice = { ...locatePractice(n, prompt, []), sourceIds: [fact.id] };
      const takes = [{ ...n, practice }];
      const { deps, asked } = scriptedDeps((req) => ({
        record:
          req.agent === "scriptWriter"
            ? {
                shots: [
                  {
                    word: 1,
                    atoms: [1],
                    scene: {
                      kind: "concept",
                      subject: { label: "Suma", icon: "cube" },
                      detail: statement,
                    },
                  },
                  {
                    word: 5,
                    reveal: 10,
                    atoms: [1],
                    scene: { kind: "retrieval", question, answer },
                  },
                ],
              }
            : {
                reviews: [1, 2].map((shot) => ({
                  shot,
                  result: "approve",
                  note: "Coincide con la narración.",
                })),
              },
      }));
      const board =
        style === "simple"
          ? simpleStoryboard(takes, new Map())
          : (await directMotion(takes, deps)).board;
      const plan = compileStoryboard(takes, board, 3);
      const { timeline, narrations, report } = plan;
      expect(report).toMatchObject({ questions: 1, cited: 1, uncited: [] });
      expect(timeline.clips[1]?.reveal).toBeCloseTo(8.4);
      const frame = (seconds: number) => {
        const { clip, progress, context } = frameAt(timeline.clips, seconds);
        return renderScene(clip.scene, progress, context);
      };
      expect(frame(8.39)).toContain("¿Cuánto");
      expect(frame(8.39)).not.toContain(answer);
      expect(frame(8.5)).toContain(answer);
      const vtt = webVtt(narrations, timeline);
      expect(vtt).toContain(question);
      expect(vtt).toContain("00:00:08.400 --> 00:00:08.920\ncinco.");
      const brief = motionBrief(takes, style);
      expect(brief.constraints.join(" ")).toContain("Escribe en español");
      expect(brief.constraints.join(" ")).not.toContain("Return one part per script");
      expect(brief.parts[0]).toMatchObject({
        language: "es",
        requiredRetrieval: practice,
      });
      expect(asked).toHaveLength(style === "simple" ? 0 : 2);
      for (const request of asked) expect(request.user).toContain('"language":"es"');
    });
  },
);

it.each([
  ["academic", "ilustración PNG local", "Use one local PNG"],
  ["diagram", "Sincroniza cada cambio", "Time each change"],
] as const)("uses only the requested %s instructions in each language", (style, es, en) => {
  const brief = withContentLanguage("es", () => motionBrief([n], style));
  expect(brief.parts[0]).toMatchObject({ language: "es" });
  expect(brief.constraints.join(" ")).toContain("Escribe en español");
  expect(brief.constraints.join(" ")).toContain(es);
  expect(brief.constraints.join(" ")).not.toContain(en);
  expect(brief.constraints.join(" ")).not.toContain("overlap");
  const english = motionBrief([n], style);
  expect(english.constraints.join(" ")).toContain(en);
  expect(english.parts[0]).not.toHaveProperty("language");
  expect(english.target).toEqual(brief.target);
});

it("keeps Spanish diagram questions, formula placeholders and answers in sync", async () => {
  await withContentLanguage("es", async () => {
    const practice = locatePractice(n, prompt, []);
    const takes = [{ ...n, practice }];
    const scene = {
      kind: "diagram",
      board: { title: question, left: { label: "Operación", terms: ["2 + 3 = ?"] } },
      answer: { title: "Resultado", left: { label: "Suma", terms: ["2 + 3 = 5"] } },
    };
    const { deps, asked } = scriptedDeps((request) => ({
      record:
        request.agent === "scriptWriter"
          ? { shots: [{ word: 1, atoms: [1], reveal: practice.reveal, scene }] }
          : { reviews: [{ shot: 1, result: "approve", note: "Suma correcta." }] },
    }));
    const { board } = await directMotion(takes, deps, 1, "academic");
    expect(asked).toHaveLength(2);
    for (const request of asked) expect(request.user).toContain('"language":"es"');
    const { timeline } = compileStoryboard(takes, board, 3);
    const at = (seconds: number) => {
      const { clip, progress, context } = frameAt(timeline.clips, seconds);
      return renderScene(clip.scene, progress, context);
    };
    const before = at(8.39);
    expect(before).toContain(question);
    expect(before).toContain("OPERACIÓN");
    expect(before).toContain("2 + 3 = ?");
    expect(before).not.toContain("2 + 3 = 5");
    expect(at(8.41)).toContain("2 + 3 = 5");
  });
});
