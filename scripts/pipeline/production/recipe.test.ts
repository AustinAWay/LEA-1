import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, it, onTestFinished } from "vitest";
import { productionArgs } from "./args.ts";
import { locateProduction } from "./inspect.ts";
import { directInstruction, replayRecipe, resolveProductionArgs } from "./recipe.ts";
import { runInWorkspace } from "./workspace.ts";

async function sealed(...visual: string[]) {
  const root = mkdtempSync(join(tmpdir(), "lesson-recipe-"));
  onTestFinished(() => rmSync(root, { recursive: true, force: true }));
  const args = productionArgs(
    ["--produce", "--course", "c", "--session", "--takes", "t", "--out", "run", ...visual],
    root,
  );
  const recipe = replayRecipe(args);
  await runInWorkspace(
    args,
    () => undefined,
    async (run) => {
      run.output.write("recordings/recipe.json", recipe);
      if (args.academic) run.output.write("artwork/board.json", {});
      return { status: "ready", stage: "video" };
    },
  );
  const replay = (...flags: string[]) =>
    resolveProductionArgs(["--produce", "--replay", "run", "--out", "copy", ...flags], root);
  return { root, dir: locateProduction(args.out).dir, recipe, replay };
}

it.each([
  ["--style", "simple"],
  ["--style", "detailed"],
  ["--motion", "rail"],
])(
  "lets a local board replace saved %s %s without overriding explicit flags",
  async (flag, mode) => {
    const { root, replay } = await sealed(flag, mode);
    const local = ["--academic", "local"];
    expect(await replay(...local)).toMatchObject({
      style: "academic",
      academic: join(root, "local"),
      rail: false,
    });
    await expect(replay(...local, flag, mode)).rejects.toThrow(/--academic/);
  },
);

it("replays generated academic diagrams without requiring local artwork", async () => {
  const { recipe, replay } = await sealed("--style", "academic");
  expect(recipe.style).toBe("diagram");
  expect(await replay()).toMatchObject({ style: "academic", academic: null });
  expect(await replay("--academic", "/from-artist")).toMatchObject({
    style: "academic",
    academic: "/from-artist",
  });
  expect(await replay("--stop-after", "voice")).toMatchObject({ through: "voice", academic: null });
});

it("inherits only the sealed artwork and respects explicit overrides and earlier stops", async () => {
  const { dir, recipe, replay } = await sealed("--continuous", "--academic", "/private/art");
  expect(recipe.style).toBe("academic");
  expect(JSON.stringify(recipe)).not.toContain("/private/art");
  expect(await replay()).toMatchObject({ style: "academic", academic: join(dir, "artwork") });
  expect(await replay("--stop-after", "storyboard")).toMatchObject({
    style: "academic",
    academic: join(dir, "artwork"),
  });
  expect(await replay("--stop-after", "voice")).toMatchObject({ through: "voice", academic: null });
  expect(await replay("--academic", "/new")).toMatchObject({ style: "academic", academic: "/new" });
  expect(await replay("--style", "simple")).toMatchObject({ style: "simple", academic: null });
  expect(await replay("--motion", "rail")).toMatchObject({ rail: true, academic: null });
  writeFileSync(join(dir, "artwork/board.json"), JSON.stringify({ tampered: true }));
  await expect(replay("--academic", "/new")).rejects.toThrow(/integrity/);
});

it("pairs new short concepts without upgrading an earlier short recording", () => {
  const root = mkdtempSync(join(tmpdir(), "lesson-mode-"));
  onTestFinished(() => rmSync(root, { recursive: true, force: true }));
  const flags = ["--produce", "--goal", "Identify even numbers", "--out", "run"];
  const fresh = productionArgs([...flags, "--live"], root);
  expect(directInstruction(fresh)).toBe("paired");
  const saved = { ...replayRecipe(fresh), directInstruction: "anchored" };
  writeFileSync(join(root, "recipe.json"), JSON.stringify(saved));
  expect(directInstruction({ ...fresh, replay: root })).toBe("anchored");
});

it("keeps the original presentation and writing budget across replays", async () => {
  const short = await sealed("--short-clips", "--style", "academic");
  expect(short.recipe.directInstruction).toBe("paired");
  expect(short.recipe.shortClips).toBe(true);
  expect(await short.replay()).toMatchObject({ shortClips: true, style: "academic" });
  expect(await short.replay("--stop-after", "scripts")).toMatchObject({ shortClips: true });
  const legacy = await sealed("--continuous", "--style", "academic");
  expect(legacy.recipe.directInstruction).toBe("anchored");
  expect(legacy.recipe.shortClips).toBeUndefined();
  expect((await legacy.replay()).shortClips).toBeUndefined();
});
