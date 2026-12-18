import { askAgent, BadRecordError } from "../atoms/ask.ts";
import type { Metered } from "../atoms/deps.ts";
import type { AtomBrief } from "../atoms/library.ts";
import { PromptBlock, prompt } from "../atoms/prompt.ts";
import { briefBlock, objectivesBlock } from "../atoms/render.ts";
import { classifyWebAddresses } from "../gates/web-addresses.ts";
import { inSpanish } from "../language.ts";
import { type SealedRecord, sealedRecord, sealedTool } from "../questions/records.ts";
import { spanishProse } from "../reading/spanish.ts";

type SealedKind = "assessment" | "task" | "learner" | "written";

export interface SealedSource {
  readonly id: string;
  readonly title: string;
  readonly tier: number | null;
  readonly evidenceKinds: readonly string[];
  readonly passages: readonly string[];
}

export interface BuiltSealedItem {
  readonly text: string;
  readonly answer: string;
  readonly kind: SealedKind;
  readonly sourceId: string | null;
  readonly objective: string;
}

export interface SealedSet {
  readonly items: readonly BuiltSealedItem[];
  readonly uncovered: readonly string[];
  readonly dropped: readonly { readonly text: string; readonly reason: string }[];
  readonly line: string;
}

const SEALED_MAX_TOKENS = 12000;
const MAX_PASSAGES = 40;
const PASSAGE_CHARS = 3000;
const REAL_KINDS: ReadonlySet<SealedKind> = new Set(["assessment", "learner"]);

const squash = (text: string) => text.normalize("NFC").toLowerCase().replace(/\s+/gu, " ").trim();

const KIND_ORDER: readonly string[] = ["assessment", "misconception", "content", "structure"];

function usable(sources: readonly SealedSource[]) {
  const ranked = [...sources].sort(
    (a, b) =>
      Number(b.evidenceKinds.includes("assessment")) -
        Number(a.evidenceKinds.includes("assessment")) || (a.tier ?? 9) - (b.tier ?? 9),
  );
  return ranked
    .flatMap((source) =>
      source.passages.map((text) => ({
        source,
        text: text.slice(0, PASSAGE_CHARS),
        kind: KIND_ORDER.find((kind) => source.evidenceKinds.includes(kind)) ?? "structure",
      })),
    )
    .slice(0, MAX_PASSAGES)
    .map((entry, index) => ({ ...entry, label: `p${index + 1}` }));
}

type Passages = ReturnType<typeof usable>;

function passagesBlock(passages: Passages) {
  return passages.length === 0
    ? prompt`No passages.`
    : PromptBlock.join(
        passages.map(
          (entry) =>
            prompt`${PromptBlock.reference(entry.label)} (${PromptBlock.word(entry.kind)}, tier ${entry.source.tier ?? 0}): ${entry.text}`,
        ),
        "\n\n",
      );
}

function itemProblem(
  item: SealedRecord["items"][number],
  passages: Passages,
  known: ReadonlySet<string>,
): string | null {
  if (!known.has(item.objective))
    return `it names ${item.objective}, which is not an outline topic`;
  if (classifyWebAddresses(`${item.text} ${item.answer}`).addresses.length > 0) {
    return "it holds a web address";
  }
  if (inSpanish()) {
    const issue = spanishProse(item.text) ?? spanishProse(item.answer);
    if (issue) return issue;
  }
  if (item.kind === "task" || item.kind === "written") return null;
  const from = passages.find((entry) => entry.label === item.source);
  if (from === undefined) return `a ${item.kind} item must name a passage`;
  return squash(from.text).includes(squash(item.text))
    ? null
    : "its question is not word for word in its passage";
}

function brokenOutline(record: SealedRecord, labels: readonly string[]): string | null {
  const known = new Set(labels);
  const bad = record.items.find((item) => !known.has(item.objective));
  return bad === undefined ? null : `${bad.objective} is not an outline topic label`;
}

interface Round {
  readonly kept: readonly BuiltSealedItem[];
  readonly dropped: readonly { readonly text: string; readonly reason: string }[];
}

function problemOf(
  item: SealedRecord["items"][number],
  passages: Passages,
  known: ReadonlySet<string>,
): string | null {
  if (!item.inScope) return "it is outside the brief's scope";
  if (item.needsPicture) return "it needs a picture, table or passage we do not have";
  return itemProblem(item, passages, known);
}

async function askRound(brief: AtomBrief, passages: Passages, meter: Metered): Promise<Round> {
  const labels = brief.objectives.map((objective) => objective.label);
  const answer = await askAgent(meter, {
    agent: "sealedSetWriter",
    promptFolder: "sealed",
    prompt: "sealed-set-writer-v1.md",
    values: {
      brief: briefBlock(brief),
      outline: objectivesBlock(brief.objectives),
      passages: passagesBlock(passages),
    },
    tool: sealedTool,
    record: sealedRecord,
    label: "sealed set writer",
    maxTokens: SEALED_MAX_TOKENS,
    validate: (record) => brokenOutline(record, labels),
  });
  const known = new Set(labels);
  const kept: BuiltSealedItem[] = [];
  const dropped: { text: string; reason: string }[] = [];
  for (const item of answer.value.items) {
    const problem = problemOf(item, passages, known);
    if (problem !== null) {
      dropped.push({ text: item.text, reason: problem });
      continue;
    }
    const sourceId = REAL_KINDS.has(item.kind)
      ? (passages.find((entry) => entry.label === item.source)?.source.id ?? null)
      : null;
    kept.push({
      text: item.text,
      answer: item.answer,
      kind: item.kind,
      sourceId,
      objective: item.objective,
    });
  }
  return { kept, dropped };
}

const unreached = (brief: AtomBrief, kept: readonly BuiltSealedItem[]) => {
  const reached = new Set(kept.map((item) => item.objective));
  return brief.objectives.filter((objective) => !reached.has(objective.label));
};

export async function buildSealedSet(
  brief: AtomBrief,
  sources: readonly SealedSource[],
  meter: Metered,
): Promise<SealedSet> {
  const passages = usable(sources);
  const first = await askRound(brief, passages, meter);
  const missing = unreached(brief, first.kept);
  const second =
    first.kept.length > 0 && missing.length > 0
      ? await askRound({ ...brief, objectives: missing }, passages, meter).catch(
          (error: unknown) => {
            if (error instanceof BadRecordError) return { kept: [], dropped: [] };
            throw error;
          },
        )
      : { kept: [], dropped: [] };
  const kept = [...first.kept, ...second.kept];
  return {
    items: kept,
    uncovered: unreached(brief, kept).map((objective) => objective.name),
    dropped: [...first.dropped, ...second.dropped],
    line: sealedLine(kept),
  };
}

export function sealedLine(items: readonly BuiltSealedItem[]): string {
  if (items.length === 0) return "No sealed questions.";
  const counts = new Map<SealedKind, number>();
  for (const item of items) counts.set(item.kind, (counts.get(item.kind) ?? 0) + 1);
  const part = (kind: SealedKind, words: string) =>
    counts.has(kind) ? [`${counts.get(kind)} ${words}`] : [];
  const parts = [
    ...part("assessment", "real assessment items"),
    ...part("task", "target tasks"),
    ...part("learner", "real learner questions"),
    ...part("written", "questions written from contents pages"),
  ];
  return `Tested against ${parts.join(", ")}.`;
}
