import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, it } from "vitest";
import { productionArgs } from "./args.ts";

const base = ["--deep", "--goal", "Read a graph", "--out", "output"];
const replay = ["--replay", "recordings"];
const parse = (...flags: string[]) => productionArgs(flags, "/project");

it("defaults to bounded corroboration and an inspectable course", () => {
  expect(parse(...base, ...replay)).toMatchObject({
    input: { goal: "Read a graph" },
    through: "course",
    out: "/project/output",
    replay: "/project/recordings",
    depth: { through: "course", minPublishers: 3 },
  });
});
it("honors zero for a library-only check or an explicit no-claims limit", () => {
  const args = parse(
    ...base,
    ...replay,
    "--atom-searches",
    "0",
    "--atom-pages",
    "0",
    "--max-atoms",
    "0",
    "--stop-after",
    "evidence",
  );
  expect(args.depth).toEqual({
    through: "evidence",
    minPublishers: 3,
    prerequisites: "assume",
    maxPages: 0,
    maxSearches: 0,
    maxAtoms: 0,
  });
});
it("teaches prerequisites for new goals and preserves recordings from before planning", () => {
  expect(parse(...base, "--live").depth.prerequisites).toBe("teach");
  expect(parse(...base, "--live", "--prerequisites", "assume").depth.prerequisites).toBe("assume");
  expect(parse(...base, ...replay).depth.prerequisites).toBe("assume");
  expect(
    parse(...base, ...replay, "--prerequisites", "teach", "--stop-after", "prerequisites"),
  ).toMatchObject({ through: "prerequisites", depth: { prerequisites: "teach" } });
  expect(() => parse(...base, "--live", "--prerequisites", "shallow")).toThrow(/prerequisites/);
  expect(() =>
    parse(...base, "--live", "--prerequisites", "assume", "--stop-after", "prerequisites"),
  ).toThrow(/prerequisites/);
  expect(() =>
    parse("--produce", "--course", "c", "--out", "o", "--prerequisites", "teach"),
  ).toThrow(/--course/);
});

it("replays the recorded prerequisite policy unless explicitly overridden", () => {
  const dir = mkdtempSync(join(tmpdir(), "prerequisite-policy-"));
  const flags = [...base, "--replay", dir];
  try {
    writeFileSync(join(dir, "recording.json"), JSON.stringify({ prerequisites: "teach" }));
    expect(parse(...flags).depth.prerequisites).toBe("teach");
    expect(parse(...flags, "--prerequisites", "assume").depth.prerequisites).toBe("assume");
    writeFileSync(join(dir, "recording.json"), JSON.stringify({ goal: "Read a graph" }));
    expect(parse(...flags).depth.prerequisites).toBe("assume");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

it("offers directed rendering styles only where the director would run", () => {
  const flags = ["--produce", "--from", "s", "--session", "--takes", "a", "--out", "o"];
  expect(parse(...flags).style).toBe("academic");
  expect(() => parse(...flags, "--continuous")).toThrow(/--continuous/);
  expect(parse(...flags, "--style", "simple").style).toBe("simple");
  expect(parse(...flags, "--stop-after", "storyboard", "--style", "detailed").style).toBe(
    "detailed",
  );
  expect(() => parse(...flags, "--style", "complex")).toThrow();
  expect(() => parse(...flags, "--style", "simple", "--motion", "rail")).toThrow(/--style/);
  expect(() => parse(...flags, "--style", "simple", "--stop-after", "voice")).toThrow(/--style/);
  expect(() => parse(...base, "--live", "--style", "simple")).toThrow(/--style/);
});

it("accepts a local academic board only for storyboard and video production", () => {
  const flags = ["--produce", "--course", "c", "--session", "--takes", "a", "--out", "o"];
  const board = ["--academic", "my lesson/board"];
  expect(parse(...flags, ...board)).toMatchObject({
    through: "video",
    style: "academic",
    academic: "/project/my lesson/board",
    rail: false,
  });
  expect(parse(...flags, ...board, "--stop-after", "storyboard").style).toBe("academic");
  expect(parse(...flags).academic).toBeNull();
  for (const conflict of [
    ["--style", "simple"],
    ["--style", "detailed"],
    ["--motion", "rail"],
    ["--stop-after", "voice"],
  ])
    expect(() => parse(...flags, ...board, ...conflict)).toThrow(/--academic/);
  expect(() => parse(...flags, "--academic", " ")).toThrow(/--academic/);
  expect(parse(...flags, "--style", "academic")).toMatchObject({
    style: "academic",
    academic: null,
  });
  expect(() => parse(...flags, ...board, "--style", "academic")).toThrow(/--academic/);
  expect(() => parse(...base, ...replay, ...board)).toThrow(/--academic/);
  expect(() => parse(...base, ...replay, "--produce", ...board, "--stop-after", "scripts")).toThrow(
    /--academic/,
  );
});

it("accepts a course with saved narration and an explicit storyboard stop", () => {
  expect(
    parse(
      "--produce",
      "--course",
      "c.json",
      ...replay,
      "--out",
      "movie",
      "--takes",
      "takes",
      "--stop-after",
      "storyboard",
    ),
  ).toMatchObject({
    input: { course: "/project/c.json" },
    through: "storyboard",
    takes: "/project/takes",
    depth: { through: "course" },
  });
  expect(parse(...base, "--produce", "--live", "--voice", "v.json")).toMatchObject({
    through: "video",
    voice: "/project/v.json",
    replay: null,
  });
  expect(parse(...base, "--produce", "--live", "--voice", "system")).toMatchObject({
    voice: null,
    builtInVoice: "system",
  });
  expect(parse(...base, "--produce", "--live", "--voice", "kokoro")).toMatchObject({
    voice: null,
    builtInVoice: "kokoro",
  });
});
it.each([
  ["unspecified provider", base],
  ["ambiguous provider", [...base, ...replay, "--live"]],
  ["ambiguous input", [...base, ...replay, "--course", "c.json"]],
  ["ignored voice profile", [...base, ...replay, "--voice", "v.json"]],
  ["conflicting audio", [...base, "--live", "--takes", "t", "--voice", "v.json"]],
  ["blank recording directory", [...base, "--live", "--replay", " "]],
  ["blank course", ["--produce", "--course", " ", "--out", "o", ...replay]],
  ["unknown stage", [...base, ...replay, "--stop-after", "wat"]],
  ["movie in research mode", [...base, ...replay, "--stop-after", "video"]],
  [
    "premature stop",
    ["--produce", "--course", "a", "--out", "o", ...replay, "--stop-after", "scope"],
  ],
  [
    "ignored search budget",
    ["--produce", "--course", "a", "--out", "o", ...replay, "--atom-searches", "2"],
  ],
  ["fractional concurrency", [...base, ...replay, "--concurrency", "2.5"]],
  ["zero workers", [...base, ...replay, "--concurrency", "0"]],
  ["unbounded workers", [...base, ...replay, "--concurrency", "9"]],
  ["negative searches", [...base, ...replay, "--atom-searches=-1"]],
  ["overflow", [...base, ...replay, "--atom-pages", "9007199254740992"]],
  ["single publisher", [...base, ...replay, "--min-publishers", "1"]],
  ["impossible support threshold", [...base, ...replay, "--min-publishers", "7"]],
  ["unknown flag", [...base, ...replay, "--deploy"]],
] as const)("rejects %s before opening a workspace", (_, flags) => {
  expect(() => parse(...flags)).toThrow();
});
it("only accepts the backup policy for researched input", () => {
  expect(parse(...base, ...replay, "--require-backup").depth).toMatchObject({
    requireBackup: true,
    minPublishers: 3,
  });
  expect(() =>
    parse("--produce", "--course", "demo.json", ...replay, "--out", "out", "--require-backup"),
  ).toThrow(/course starts/);
});

it("prepares a course with no provider and refuses to imply live generation", () => {
  const flags = ["--produce", "--course", "c.json", "--out", "movie"];
  expect(parse(...flags)).toMatchObject({ through: "prompts", replay: null });
  expect(parse(...flags, "--stop-after", "prompts").through).toBe("prompts");
  expect(() => parse(...flags, "--stop-after", "scripts")).toThrow(/--live/);
  expect(() => parse(...flags, "--takes", "t")).toThrow(/--live/);
});

it("makes a session explicit and requires supplied speech for the rail film", () => {
  const flags = ["--produce", "--course", "c.json", "--out", "movie", "--session"];
  expect(parse(...flags)).toMatchObject({ through: "scripts", session: true, rail: false });
  expect(parse(...flags, "--takes", "a").through).toBe("video");
  expect(parse(...flags, "--takes", "a", "--stop-after", "voice").through).toBe("voice");
  expect(parse(...flags, "--takes", "a", "--motion", "rail")).toMatchObject({
    through: "video",
    session: true,
    rail: true,
    takes: "/project/a",
  });
  for (const invalid of [
    ["--live"],
    replay,
    ["--voice", "v"],
    ["--motion", "rail"],
    ["--takes", "a", "--motion", "unknown"],
  ])
    expect(() => parse(...flags, ...invalid)).toThrow();
  expect(() => parse(...base, "--produce", "--session")).toThrow(/--sources/);
  expect(() => parse(...base, "--produce", "--live", "--motion", "rail")).toThrow(/course/);
});

it("takes a session goal from local sources through video with no live credentials", () => {
  const flags = ["--produce", "--session", "--goal", "Mental arithmetic", "--out", "out"];
  const sources = ["--sources", "books/index.json"];
  expect(parse(...flags, ...sources)).toMatchObject({
    through: "video",
    session: true,
    depth: { prerequisites: "teach", minPublishers: 3 },
    sources: "/project/books/index.json",
    voice: null,
    takes: null,
    replay: null,
  });
  expect(parse(...flags, ...sources, "--stop-after", "evidence").depth.through).toBe("evidence");
  expect(parse(...flags, ...sources, "--stop-after", "transfer").through).toBe("transfer");
  for (const invalid of [["--live"], replay, ["--voice", "v.json"], ["--sources", " "]])
    expect(() => parse(...flags, ...sources, ...invalid)).toThrow();
  expect(() => parse(...base, "--live", ...sources)).toThrow(/--session/);
  expect(() => parse("--produce", "--session", "--course", "c", ...sources)).toThrow(/--goal/);
});

it("offers explicit local speech when continuing a session without supplied audio", () => {
  for (const input of ["--from", "--course"]) {
    const flags = ["--produce", input, "c", "--session", "--voice", "local", "--out", "out"];
    expect(parse(...flags)).toMatchObject({ through: "video", voice: null, takes: null });
    expect(() => parse(...flags, "--takes", "audio")).toThrow(/--takes/);
    expect(() => parse(...flags, "--motion", "rail")).toThrow(/--motion/);
    expect(() => parse(...flags, "--stop-after", "scripts")).toThrow(/--voice/);
  }
});

it("accepts the computer's built-in voice for a session", () => {
  const flags = ["--produce", "--course", "c", "--session", "--voice", "system", "--out", "out"];
  expect(parse(...flags)).toMatchObject({ voice: null, builtInVoice: "system" });
  const kokoro = flags.map((flag) => (flag === "system" ? "kokoro" : flag));
  expect(parse(...kokoro)).toMatchObject({ voice: null, builtInVoice: "kokoro" });
  expect(() => parse(...flags, "--takes", "audio")).toThrow(/--takes/);
});

it("builds a solved bank only from a researched goal after transfer", () => {
  const run = ["--produce", "--goal", "Order dates", "--out", "lesson", "--live"];
  expect(parse(...run).questions).toBe(false);
  expect(parse(...run, "--questions")).toMatchObject({ questions: true, through: "video" });
  expect(parse(...run, "--stop-after", "questions")).toMatchObject({
    questions: true,
    through: "questions",
  });
  expect(() => parse(...run, "--questions", "--stop-after", "transfer")).toThrow(/Question banks/);
  expect(() => parse("--produce", "--course", "c", "--live", "--out", "d", "--questions")).toThrow(
    /Question banks/,
  );
  expect(() => parse(...base, "--live", "--stop-after", "questions")).toThrow(/Question banks/);
});

it("defaults to separate academic videos for fresh goals and courses", () => {
  const run = ["--produce", "--goal", "Order dates", "--out", "lesson"];
  expect(parse(...run, "--live")).toMatchObject({ shortClips: true, style: "academic" });
  expect(parse("--produce", "--course", "c", "--session", "--out", "course")).toMatchObject({
    shortClips: true,
    style: "academic",
  });
  expect(parse(...run, "--live", "--style", "simple")).toMatchObject({
    shortClips: true,
    style: "simple",
  });
  expect(parse(...run, "--session", "--sources", "data").shortClips).toBe(true);
  expect(parse(...run, "--live", "--continuous").shortClips).toBeUndefined();
  expect(parse(...run, ...replay).shortClips).toBeUndefined();
  expect(() => parse(...run, "--live", "--continuous", "--short-clips")).toThrow(/continuous/);
  expect(() =>
    parse("--produce", "--from", "sealed", "--out", "lesson", "--live", "--short-clips"),
  ).toThrow(/short-clips/);
});
