import { askAgent, ModelDeclinedError } from "../atoms/ask.ts";
import type { Metered } from "../atoms/deps.ts";
import { type AtomBrief, objectivesFrom } from "../atoms/library.ts";
import { PromptBlock, prompt } from "../atoms/prompt.ts";
import { type ContentLanguage, inSpanish } from "../language.ts";
import type { WebSearch } from "../model/stand-ins/search.ts";
import { type Anchor, type AnchorProbe, anchorsBlock, probeAnchors } from "./anchors.ts";
import { estimateSize, type SizeEstimate, type StageSample, stageTimesFrom } from "./estimate.ts";
import {
  type Classification,
  classifyRecord,
  type OutlineRecord,
  outlineRecord,
  SCOPING_TOOLS,
  type ScoperRecord,
  scoperRecord,
} from "./records.ts";

export const REFUSED_REPLY =
  "I can't build a course on this. The AI models this product runs on won't write about it. You can reword the goal or choose a narrower part.";
export const UNCLEAR_REPLY =
  "What would you like to learn? For example: AP US History, how vaccines train the immune system, or building a website.";

export const COMPLETE_REPLY =
  "Here is a draft outline. Check the topics, the size and the price below, then choose how fast to build it.";

const MAX_TOKENS = 4000;

export interface ScopeTurn {
  readonly role: "user" | "assistant";
  readonly text: string;
}

export interface ScopeBrief extends Omit<ScoperRecord, "missing" | "question" | "choices"> {
  readonly goalKind: Classification["kind"];
  readonly freshness: Classification["freshness"];
  readonly language: ContentLanguage;
  readonly requestLanguage: string;
  readonly needs: readonly string[];
}

export interface ScopeDraft {
  readonly status: "refused" | "unclear" | "asking" | "complete";
  readonly message: string;
  readonly classification: Classification | null;
  readonly anchors: readonly Anchor[];
  readonly brief: ScopeBrief | null;
  readonly missing: readonly string[];
  readonly choices: readonly string[];
  readonly title: string | null;
  readonly outline: OutlineRecord["units"];
  readonly estimate: SizeEstimate | null;
  readonly probe?: AnchorProbe;
}

export interface ScopeDeps {
  readonly meter: Metered;
  readonly search?: WebSearch;
  readonly stageSamples?: readonly StageSample[];
  readonly beforeOutline?: () => Promise<void>;
}

export interface ScopeStart {
  readonly classification: Classification;
  readonly anchors: readonly Anchor[];
  readonly probe?: AnchorProbe;
}

function stopMessage(status: "refused" | "unclear") {
  if (!inSpanish()) return status === "refused" ? REFUSED_REPLY : UNCLEAR_REPLY;
  return status === "refused"
    ? "Los modelos no pudieron crear este curso. Puedes reformular la meta o elegir un tema más concreto."
    : "¿Qué te gustaría aprender? Por ejemplo, cómo leer un mapa o cómo crear una página web.";
}

function ended(status: "refused" | "unclear", classification: Classification | null): ScopeDraft {
  return {
    status,
    message: stopMessage(status),
    classification,
    anchors: [],
    brief: null,
    missing: [],
    choices: [],
    title: null,
    outline: [],
    estimate: null,
  };
}

function classificationBlock(found: Classification) {
  return prompt`Kind: ${found.kind ?? "none"}
Freshness: ${found.freshness}
Request language: ${found.requestLanguage}
Subjects: ${found.subjects.join("; ") || "none"}
Needs: ${found.needs.join("; ") || "none"}`;
}

function turnsBlock(turns: readonly ScopeTurn[]) {
  if (turns.length === 0) return prompt`No questions have been asked yet.`;
  return PromptBlock.join(
    turns.map((turn) =>
      turn.role === "user" ? prompt`Person: ${turn.text}` : prompt`Scoper: ${turn.text}`,
    ),
    "\n",
  );
}

function briefBlockOf(brief: ScopeBrief) {
  return prompt`Goal: ${brief.goal}
Goal kind: ${brief.goalKind ?? "not set"}
Anchor: ${brief.anchor ?? "none"}
Audience: ${brief.audience}
Starts from: ${brief.startsFrom}
Depth: ${brief.depth}
In scope: ${brief.inScope.join("; ") || "none given"}
Out of scope: ${brief.outOfScope.join("; ") || "none given"}
Evidence: ${brief.evidence}`;
}

async function classify(goal: string, meter: Metered): Promise<Classification | "refused"> {
  try {
    const answer = await askAgent(meter, {
      agent: "classifier",
      liveOnly: true,
      promptFolder: "scoping",
      prompt: "classifier-v1.md",
      values: { goal: prompt`${goal}` },
      tool: SCOPING_TOOLS.classify,
      record: classifyRecord,
      label: "classifier",
      maxTokens: MAX_TOKENS,
    });
    return answer.value;
  } catch (error) {
    if (error instanceof ModelDeclinedError) return "refused";
    throw error;
  }
}

async function fillBrief(
  goal: string,
  found: Classification,
  anchors: PromptBlock,
  turns: readonly ScopeTurn[],
  meter: Metered,
) {
  const scoped = await askAgent(meter, {
    agent: "scoper",
    liveOnly: true,
    promptFolder: "scoping",
    prompt: "scoper-v1.md",
    values: {
      goal: prompt`${goal}`,
      classification: classificationBlock(found),
      anchors,
      turns: turnsBlock(turns),
    },
    tool: SCOPING_TOOLS.scoper,
    record: scoperRecord,
    label: "scoper",
    maxTokens: MAX_TOKENS,
  });
  const { missing, question, choices, ...slots } = scoped.value;
  const brief: ScopeBrief = {
    ...slots,
    goalKind: found.kind,
    freshness: found.freshness,
    language: inSpanish() ? "es" : "en",
    requestLanguage: found.requestLanguage,
    needs: found.needs,
  };
  return { brief, missing, question, choices };
}

async function draftOutline(brief: ScopeBrief, anchors: PromptBlock, meter: Metered) {
  const outlined = await askAgent(meter, {
    agent: "outliner",
    liveOnly: true,
    promptFolder: "scoping",
    prompt: "outliner-v1.md",
    values: { brief: briefBlockOf(brief), anchors },
    tool: SCOPING_TOOLS.outline,
    record: outlineRecord,
    label: "outliner",
    maxTokens: MAX_TOKENS,
    validate: (record) => {
      if (record.units.length === 0) return "the outline has no units";
      return record.units.some((unit) => unit.topics.length === 0) ? "a unit has no topics" : null;
    },
  });
  return outlined.value;
}

async function startOf(goal: string, deps: ScopeDeps): Promise<ScopeStart | ScopeDraft> {
  const found = await classify(goal, deps.meter);
  if (found === "refused") return ended("refused", null);
  if (found.unclear || found.kind === null) return ended("unclear", found);
  return { classification: found, ...(await probeAnchors(goal, deps.search, found.subjects)) };
}

export async function scopeCourse(
  goal: string,
  turns: readonly ScopeTurn[],
  deps: ScopeDeps,
  known?: ScopeStart,
): Promise<ScopeDraft> {
  const start = known ?? (await startOf(goal, deps));
  if ("status" in start) return start;
  const { classification, anchors } = start;
  const probed = start.probe === undefined ? {} : { probe: start.probe };
  const anchorText = anchorsBlock(anchors);
  try {
    const filled = await fillBrief(goal, classification, anchorText, turns, deps.meter);
    const asking = {
      ...probed,
      classification,
      anchors,
      brief: filled.brief,
      missing: filled.missing,
      choices: filled.choices,
    };
    if (filled.question !== null) {
      return {
        ...asking,
        status: "asking",
        message: filled.question,
        title: null,
        outline: [],
        estimate: null,
      };
    }
    await deps.beforeOutline?.();
    const outlined = await draftOutline(filled.brief, anchorText, deps.meter);
    const topicCount = outlined.units.reduce((sum, unit) => sum + unit.topics.length, 0);
    return {
      ...asking,
      status: "complete",
      message: inSpanish()
        ? "Aquí tienes un primer esquema del curso. Revisa los temas y la duración estimada."
        : COMPLETE_REPLY,
      title: outlined.title,
      outline: outlined.units,
      estimate: estimateSize(
        topicCount,
        stageTimesFrom(deps.stageSamples ?? [], classification.kind),
      ),
    };
  } catch (error) {
    if (error instanceof ModelDeclinedError) return ended("refused", classification);
    throw error;
  }
}

const BEST_READING_ANSWER =
  "Go with your best reading of my goal and fill the rest of the brief yourself.";

export async function scopeWithoutPerson(goal: string, deps: ScopeDeps): Promise<ScopeDraft> {
  const first = await scopeCourse(goal, [], deps);
  if (first.status !== "asking" || first.classification === null) return first;
  return scopeCourse(
    goal,
    [
      { role: "assistant", text: first.message },
      {
        role: "user",
        text: inSpanish()
          ? "Completa los detalles según tu mejor interpretación de mi meta."
          : BEST_READING_ANSWER,
      },
    ],
    deps,
    {
      classification: first.classification,
      anchors: first.anchors,
      ...(first.probe === undefined ? {} : { probe: first.probe }),
    },
  );
}

export function atomBriefOf(brief: ScopeBrief, outline: OutlineRecord["units"]): AtomBrief {
  return {
    goal: brief.goal,
    goalKind: brief.goalKind,
    audience: brief.audience,
    depth: brief.depth,
    inScope: brief.inScope,
    outOfScope: brief.outOfScope,
    objectives: objectivesFrom({ units: outline }),
  };
}
