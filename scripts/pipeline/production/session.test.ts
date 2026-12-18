import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { expect, it, onTestFinished } from "vitest";
import { z } from "zod";
import { readJsonFile, writeJsonAtomic } from "../../../src/pipeline/run/json-file.ts";
import { inspectProduction, locateProduction } from "./inspect.ts";
import { runProduction } from "./produce.ts";
import { sessionReviews, sessionTransfer } from "./session.ts";

const request = z.object({
  label: z.string(),
  system: z.string(),
  model: z.string(),
  user: z.string(),
  requestSha256: z.string(),
  responseFile: z.string(),
});

it("records a Spanish session and restores its language before looking up offline answers", async () => {
  const cwd = mkdtempSync(join(tmpdir(), "sesion-"));
  onTestFinished(() => rmSync(cwd, { recursive: true, force: true }));
  writeFileSync(
    join(cwd, "mapa.html"),
    "<title>Mapas</title><p>Busca el símbolo del mapa en la leyenda.</p>",
  );
  writeJsonAtomic(join(cwd, "fuentes.json"), [
    { url: "https://example.org/mapas", file: "mapa.html" },
  ]);
  const responses = new Map<string, object>([
    ["classifier", { ...answers.get("classifier"), subjects: ["mapas"], requestLanguage: "es" }],
    [
      "scoper",
      {
        ...answers.get("scoper"),
        goal: "Al terminar puedo leer un mapa.",
        audience: "Principiantes",
        startsFrom: "Lenguaje cotidiano",
        inScope: ["Símbolos"],
        outOfScope: ["Coordenadas"],
        evidence: "Localizar una parada de autobús.",
      },
    ],
    [
      "outliner",
      {
        title: "Leer un mapa",
        units: [{ title: "Señales", topics: [{ name: "Símbolos", anchor: "p1" }] }],
      },
    ],
  ]);
  const labels: string[] = [];
  const respond = (line: string) => {
    if (!line.startsWith("session: ")) return;
    const file = line.slice("session: ".length);
    const item = request.parse(readJsonFile(file));
    expect(item.system).toContain("es-419");
    expect(item.system).not.toContain("courses are built in English");
    labels.push(item.label);
    writeJsonAtomic(join(dirname(file), item.responseFile), {
      author: "tester",
      requestSha256: item.requestSha256,
      result: responses.get(item.label),
    });
  };
  const original = [
    "--produce",
    "--goal",
    "¿Cómo leo un mapa?",
    "--session",
    "--sources",
    "fuentes.json",
    "--stop-after",
    "scope",
    "--out",
    "original",
  ];
  expect(await runProduction(original, cwd, respond)).toBe(0);
  const replay = ["--produce", "--replay", "original", "--out", "copia"];
  expect(await runProduction(replay, cwd, respond)).toBe(0);
  expect(labels).toEqual([...responses.keys()]);
  const copy = locateProduction(join(cwd, "copia"));
  expect(readJsonFile(join(copy.dir, "01-scope.json"))).toMatchObject({
    brief: { language: "es", requestLanguage: "es" },
  });
  const calls = z
    .array(z.object({ service: z.string() }).passthrough())
    .parse(readJsonFile(join(copy.dir, "stage-costs.json")));
  expect(calls.filter((entry) => entry.service === "chat")).toMatchObject(
    labels.map((agent) => ({
      agent,
      model: `session/${agent}`,
      driver: "recorded",
      vendor: null,
      answeredModel: null,
      priced: false,
      usd: null,
    })),
  );
  expect(await inspectProduction(["--inspect", "copia", "--verify"], cwd)).toMatchObject({
    mode: "replay",
    language: "es",
    stage: "scope",
  });
  await expect(runProduction([...replay, "--language=en"], cwd, respond)).rejects.toThrow(
    /language/,
  );
  await expect(inspectProduction(["--inspect", "original", "--language=en"], cwd)).rejects.toThrow(
    /language/,
  );
  const source = locateProduction(join(cwd, "original"));
  const raw = [
    "--produce",
    "--goal",
    "¿Cómo leo un mapa?",
    "--stop-after",
    "scope",
    "--replay",
    join(source.dir, "recordings"),
    "--out",
    "from-recordings",
  ];
  expect(await runProduction(raw, cwd, respond)).toBe(0);
  expect(locateProduction(join(cwd, "from-recordings")).state.language).toBe("es");
  await expect(runProduction([...raw, "--language=en"], cwd, respond)).rejects.toThrow(/language/);
});

it("identifies only the roles that actually ran in a session transfer test", () => {
  const missing = { solverModel: "solver", passed: false, grader: null };
  expect(sessionTransfer(missing)).toEqual({ ...missing, solverModel: "session/questionSolver" });
  expect(sessionTransfer({ solverModel: "solver", graderModel: "grader", passed: true })).toEqual({
    solverModel: "session/questionSolver",
    graderModel: "session/freeResponseGrader",
    passed: true,
  });
});

it("preserves motion review decisions without attributing session work to live providers", () => {
  const reviews = [{ shot: 1, result: "approve" as const, note: "Se ve el cambio de orden." }];
  const result = sessionReviews([
    {
      id: "orden",
      fingerprint: "abc",
      attempts: [
        {
          round: 1,
          madeBy: "anthropic",
          checkedBy: "stand-in",
          writerModel: "writer",
          checkerModel: "checker",
          reviews,
        },
      ],
    },
  ]);
  expect(result[0]?.attempts).toEqual([
    {
      round: 1,
      madeBy: null,
      checkedBy: null,
      writerModel: "session/scriptWriter",
      checkerModel: "session/scriptAccuracyJudge",
      reviews,
    },
  ]);
});

const answers = new Map<string, object>([
  [
    "classifier",
    {
      kind: "interest",
      unclear: false,
      freshness: "stable",
      subjects: ["maps"],
      requestLanguage: "en",
      needs: [],
    },
  ],
  [
    "scoper",
    {
      goal: "After this course I can follow a map.",
      anchor: null,
      audience: "beginner",
      startsFrom: "everyday language",
      depth: "working",
      inScope: ["Map symbols"],
      outOfScope: ["Coordinates"],
      deadline: null,
      role: "learner",
      evidence: "Find a bus stop",
      missing: [],
      question: null,
      choices: [],
    },
  ],
  [
    "outliner",
    {
      title: "How Maps Work",
      units: [{ title: "Reading maps", topics: [{ name: "Symbols", anchor: "p1" }] }],
    },
  ],
  [
    "prerequisite planning",
    {
      foundations: [{ label: "o2", name: "Match two shapes", unit: "Shapes" }],
      roots: [{ objective: "o2", startingPoint: "Spot two identical squares." }],
      edges: [{ objective: "o1", needs: "o2", reason: "Match the symbol to its key." }],
    },
  ],
]);

it("starts from a goal and a local article, then reproduces the prerequisite plan offline", async () => {
  const cwd = mkdtempSync(join(tmpdir(), "goal-session-"));
  onTestFinished(() => rmSync(cwd, { recursive: true, force: true }));
  const source = join(cwd, "map.html");
  writeFileSync(source, "<title>Maps</title><p>Look up each shape in the map key.</p>");
  writeJsonAtomic(join(cwd, "library.json"), [
    { url: "https://example.org/maps", file: "map.html" },
  ]);
  const args = [
    "--produce",
    "--language=en",
    "--goal",
    "How do I read maps?",
    "--stop-after",
    "prerequisites",
  ];
  const labels: string[] = [];
  const respond = (line: string) => {
    if (!line.startsWith("session: ")) return;
    const file = line.slice("session: ".length);
    const q = request.parse(readJsonFile(file));
    expect(q.model).toMatch(/^session\//u);
    if (q.label === "scoper") expect(q.user).toContain("Look up each shape");
    labels.push(q.label);
    writeJsonAtomic(join(dirname(file), q.responseFile), {
      author: "tester",
      requestSha256: q.requestSha256,
      result: answers.get(q.label),
    });
  };
  const local = [...args, "--session", "--sources", "library.json", "--out", "out"];
  expect(await runProduction(local, cwd, respond)).toBe(0);
  expect(labels).toEqual([...answers.keys()]);
  expect(await inspectProduction(["--inspect", "out", "--verify"], cwd)).toMatchObject({
    mode: "session",
    stage: "prerequisites",
    accounting: { calls: 4, unpriced: 4, usd: 0 },
  });
  const { dir } = locateProduction(join(cwd, "out"));
  rmSync(source);
  const replay = [...args, "--replay", join(dir, "recordings"), "--out", "replay"];
  expect(await runProduction(replay, cwd, respond)).toBe(0);
  const rerun = locateProduction(join(cwd, "replay"));
  expect(readJsonFile(join(rerun.dir, "01-prerequisites.json"))).toEqual(
    readJsonFile(join(dir, "01-prerequisites.json")),
  );
  const direct = ["--produce", "--replay", "out", "--out", "direct"];
  expect(await runProduction(direct, cwd, respond)).toBe(0);
  const restored = locateProduction(join(cwd, "direct"));
  expect(restored.state).toMatchObject({ mode: "replay", stage: "prerequisites" });
  expect(readJsonFile(join(restored.dir, "01-prerequisites.json"))).toEqual(
    readJsonFile(join(dir, "01-prerequisites.json")),
  );
  expect(labels).toHaveLength(4);
});
