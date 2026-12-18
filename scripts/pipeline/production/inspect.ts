import { existsSync, lstatSync } from "node:fs";
import { join, resolve } from "node:path";
import { parseArgs } from "node:util";
import { z } from "zod";
import { withContentLanguage } from "../../../src/pipeline/language.ts";
import { readJsonFile } from "../../../src/pipeline/run/json-file.ts";
import { isTopicLabel } from "../../../src/pipeline/video/motion/scene-schema.ts";
import { quizQuestion } from "./bank-cards.ts";
import { verify } from "./integrity.ts";
import { publicationImpact } from "./references.ts";
import { snapshot } from "./still.ts";

const identity = z.string().min(1);
const runSchema = z.looseObject({
  format: z.literal("production-run-v1"),
  language: z.enum(["en", "es"]).default("en"),
  directory: z.string().regex(/^runs[\\/]run-[a-zA-Z0-9]+$/u),
  mode: z.enum(["prepare", "session", "replay", "live"]),
  status: identity,
  stage: identity,
  integrity: z.object({ digest: identity, count: z.int() }).optional(),
});

const film = z.object({
  format: z.literal("lesson-index-v1"),
  source: identity,
  fps: z.int().positive(),
  frames: z.int().positive(),
  parts: z.array(z.looseObject({ id: identity })),
  facts: z.array(z.looseObject({ id: identity, atom: identity.nullable() })),
  corrections: z
    .array(z.looseObject({ id: identity, atom: identity, role: z.literal("misconception") }))
    .optional(),
  shots: z.array(
    z
      .looseObject({
        cell: identity,
        firstFrame: z.int().nonnegative(),
        lastFrame: z.int().nonnegative(),
        sources: z.array(identity),
        reveal: z.number().nullable(),
      })
      .refine((s) => s.sources.length > 0 || (s.reveal === null && isTopicLabel(s.scene, s.topic))),
  ),
});

const sourceIndex = z.union([
  film,
  film
    .pick({ facts: true, corrections: true })
    .extend({ format: z.literal("practice-index-v1") })
    .transform((index) => ({ ...index, shots: [] })),
]);

export function locateProduction(root: string) {
  let dir = root;
  if (existsSync(join(root, "production.json"))) {
    const latest = runSchema.parse(readJsonFile(join(root, "production.json")));
    dir = join(root, latest.directory);
    if (lstatSync(join(root, "runs")).isSymbolicLink() || lstatSync(dir).isSymbolicLink())
      throw new Error("inspect: expected a local run directory");
  }
  const state = runSchema.parse(readJsonFile(join(dir, "run.json")));
  return { dir, state };
}

function settings(argv: readonly string[], cwd: string) {
  const { values: v } = parseArgs({
    args: [...argv],
    options: {
      inspect: { type: "string" },
      language: { type: "string" },
      verify: { type: "boolean" },
      at: { type: "string" },
      frame: { type: "string" },
      still: { type: "string" },
      atom: { type: "string" },
      quiz: { type: "boolean" },
      publishers: { type: "boolean" },
      "without-publisher": { type: "string", multiple: true },
      question: { type: "string" },
    },
  });
  if (!v.inspect?.trim()) throw new Error("Supply --inspect <directory>");
  if (
    [v.at, v.frame, v.atom, v.quiz, v.question, v.publishers, v["without-publisher"]].filter(
      (x) => x !== undefined,
    ).length > 1
  )
    throw new Error(
      "Use one of --at <seconds>, --frame <number>, --atom <id>, --quiz, --question <id>, --publishers or --without-publisher <domain>",
    );
  if (v.frame !== undefined && !/^\d+$/u.test(v.frame))
    throw new Error("--frame expects a zero-based frame number");
  if (v.at !== undefined && !/^\d+(?:\.\d+)?$/u.test(v.at))
    throw new Error("--at expects elapsed seconds");
  if (v.atom !== undefined && !v.atom.trim()) throw new Error("--atom expects an ID");
  if (v.question !== undefined && !v.question.trim()) throw new Error("--question expects an ID");
  if (
    v.still !== undefined &&
    ((v.at === undefined && v.frame === undefined) || !/\.(png|svg)$/u.test(v.still))
  )
    throw new Error("Use --still <file.png|file.svg> with --frame or --at");
  return {
    ...v,
    still: v.still ? resolve(cwd, v.still) : undefined,
    ...locateProduction(resolve(cwd, v.inspect)),
  };
}

type Selection = ReturnType<typeof settings>;

function questions(dir: string) {
  const path = join(dir, "lesson.questions.json");
  if (!existsSync(path)) throw new Error("inspect: generate questions or a storyboard first");
  return z.array(quizQuestion).parse(readJsonFile(path));
}

function solutions(dir: string) {
  return z
    .array(
      z.looseObject({
        id: identity,
        sourceIds: z.array(identity).min(1),
        answer: identity,
        feedback: identity,
      }),
    )
    .parse(readJsonFile(join(dir, "lesson.solutions.json")));
}

function linkedQuestions(dir: string, facts: readonly { id: string }[]) {
  if (!existsSync(join(dir, "lesson.solutions.json"))) return [];
  const ids = new Set(facts.map((f) => f.id));
  return solutions(dir)
    .filter((a) => a.sourceIds.some((id) => ids.has(id)))
    .map((a) => a.id);
}

function forPublishers(selection: Selection) {
  const { dir } = selection;
  if (!existsSync(join(dir, "03-evidence.json")))
    throw new Error("inspect: this run has no researched claims");
  const impact = publicationImpact(dir, selection["without-publisher"] ?? []);
  const lesson = join(dir, "lesson.sources.json");
  if (!impact.omitted.length || !existsSync(lesson)) return impact;
  const index = sourceIndex.parse(readJsonFile(lesson));
  const changed = new Set(impact.atoms.filter((a) => a.action !== "retain").map((a) => a.id));
  const facts = index.facts.filter((f) => f.atom && changed.has(f.atom));
  const ids = new Set(facts.map((f) => f.id));
  const shots = index.shots
    .filter((s) => s.sources.some((id) => ids.has(id)))
    .map(({ cell, firstFrame, lastFrame }) => ({ cell, firstFrame, lastFrame }));
  return {
    ...impact,
    affected: { facts: facts.map((f) => f.id), shots, questions: linkedQuestions(dir, facts) },
  };
}

function forQuestion({ dir, question }: Selection) {
  const item = questions(dir).find((q) => q.id === question);
  if (!item) throw new Error(`inspect: no such question ${question}`);
  const answer = solutions(dir).find((a) => a.id === question);
  if (!answer) throw new Error(`inspect: missing solution for ${question}`);
  const index = sourceIndex.parse(readJsonFile(join(dir, "lesson.sources.json")));
  const facts = index.facts.filter((f) => answer.sourceIds.includes(f.id));
  if (facts.length !== answer.sourceIds.length) throw new Error("inspect: missing answer sources");
  return { item, solution: answer, facts };
}

function original(dir: string, atom: string | undefined) {
  const path = join(dir, "03-atoms.json");
  if (!existsSync(path)) return undefined;
  const data = z
    .object({
      topics: z.array(
        z.object({ name: identity, atoms: z.array(z.looseObject({ id: identity })) }),
      ),
    })
    .parse(readJsonFile(path));
  for (const t of data.topics) {
    const found = t.atoms.find((a) => a.id === atom);
    if (found) return { topic: t.name, ...found };
  }
  return undefined;
}

function forAtom({ atom, dir }: Selection) {
  const path = join(dir, "lesson.sources.json");
  const index = existsSync(path) ? sourceIndex.parse(readJsonFile(path)) : null;
  const fact = index?.facts.find((f) => f.atom === atom || f.id === atom);
  const correction = index?.corrections?.find((c) => c.atom === atom || c.id === atom);
  const source = fact?.atom ?? correction?.atom ?? atom;
  const evidence = join(dir, "03-evidence.json");
  const schema = z.object({ atoms: z.array(z.looseObject({ id: identity })) });
  const review = existsSync(evidence)
    ? schema.parse(readJsonFile(evidence)).atoms.find((a) => a.id === source)
    : undefined;
  const extracted = original(dir, source);
  if (!fact && !correction && !review && !extracted)
    throw new Error(`inspect: no such atom ${atom}`);
  return {
    fact,
    correction,
    review,
    extracted,
    questions: linkedQuestions(dir, fact ? [fact] : []),
    shots: fact ? index?.shots.filter((s) => s.sources.includes(fact.id)) : [],
  };
}

async function forFrame({ dir, frame, at, still }: Selection) {
  const index = film.parse(readJsonFile(join(dir, "lesson.sources.json")));
  const n = frame === undefined ? Math.floor(Number(at) * index.fps) : Number(frame);
  if (!Number.isSafeInteger(n) || n >= index.frames)
    throw new Error(`inspect: frame outside 0 through ${index.frames - 1}`);
  const shot = index.shots.find((s) => s.firstFrame <= n && s.lastFrame >= n);
  if (!shot) throw new Error(`inspect: missing shot for frame ${n}`);
  const part = index.parts.find((p) => p.id === shot.cell);
  const facts = index.facts.filter((f) => shot.sources.includes(f.id));
  if (
    !part ||
    facts.length !== shot.sources.length ||
    (!shot.sources.length && part.title !== shot.topic)
  )
    throw new Error("inspect: incomplete shot references");
  const seconds = n / index.fps;
  const phase =
    shot.reveal === null ? "instruction" : seconds < shot.reveal ? "question" : "answer";
  return {
    frame: n,
    seconds,
    phase,
    source: index.source,
    shot,
    part,
    facts,
    questions: linkedQuestions(dir, facts),
    ...(await snapshot(shot, { seconds, frame: n, dir, path: still })),
  };
}

export async function inspectProduction(argv: readonly string[], cwd: string) {
  const selection = settings(argv, cwd);
  const { dir, state } = selection;
  if (selection.language !== undefined && selection.language !== state.language)
    throw new Error("Inspect requires the recorded language");
  let verified: Awaited<ReturnType<typeof verify>> | undefined;
  if (selection.verify) {
    if (!state.integrity)
      throw new Error(`inspect: ${state.status} run has no completed checksums`);
    verified = await verify(dir, state.integrity.digest);
    if (verified.files !== state.integrity.count)
      throw new Error("inspect: artifact count mismatch");
  }
  const header = {
    directory: state.directory,
    language: state.language,
    mode: state.mode,
    status: state.status,
    stage: state.stage,
    verified,
  };
  if (selection.publishers || selection["without-publisher"])
    return { ...header, ...forPublishers(selection) };
  if (selection.quiz) return { ...header, questions: questions(dir) };
  if (selection.question !== undefined) return { ...header, ...forQuestion(selection) };
  if (selection.atom !== undefined) return { ...header, ...forAtom(selection) };
  if (selection.at !== undefined || selection.frame !== undefined)
    return { ...header, ...(await withContentLanguage(state.language, () => forFrame(selection))) };
  return { ...state, verified };
}
