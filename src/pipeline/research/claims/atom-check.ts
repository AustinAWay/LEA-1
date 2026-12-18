import { z } from "zod";
import { BadRecordError, ModelDeclinedError } from "../../atoms/ask.ts";
import { checkerCompany, type Metered } from "../../atoms/deps.ts";
import { toolFor } from "../../atoms/records.ts";
import { findWebAddresses } from "../../gates/output-screen.ts";
import { joinPrompt, promptText } from "../../prompts/untrusted.ts";
import { cleanPageText } from "../clean.ts";
import { evidenceOf, meetsBar } from "../evidence.ts";
import { ENOUGH_SOURCES } from "../ladder.ts";
import { askResearch, wrapUntrusted } from "../prompt.ts";
import {
  citation,
  MAX_PASSAGE_CHARS,
  type Passage,
  publisher,
  type Target,
  usableTier,
} from "./atom-library.ts";
import { evidenceTerms, terms } from "./atom-terms.ts";
import type { AtomEvidence, AtomResearch, PassageDecision, SourceAudit } from "./atom-types.ts";
import { independenceProblem } from "./independence.ts";

const reason = z
  .string()
  .trim()
  .min(1)
  .max(320)
  .refine(
    (text) => !cleanPageText(text).suspect && !findWebAddresses(text).length,
    "unsafe rationale",
  );
const excerpt = z
  .string()
  .trim()
  .max(800)
  .refine(
    (text) => !text || (text.match(/[\p{L}\p{N}]+/gu)?.length ?? 0) >= 2,
    "a quote is only a fragment",
  );
const relations = ["supports", "contradicts", "insufficient"] as const;
const reviewRecord = z.strictObject({
  primary: z.enum(relations),
  reason,
  findings: z.array(
    z.strictObject({
      passage: z.string(),
      relation: z.enum([...relations, "dependent"]),
      quote: excerpt,
      reason,
    }),
  ),
});

type ReviewRecord = z.infer<typeof reviewRecord>;
type Review = Pick<AtomResearch, "status" | "reason" | "evidence" | "checkedBy" | "audit">;
const tool = toolFor(
  "atom_evidence",
  "Check the primary quote and classify each independent passage",
  reviewRecord,
);

function problem(record: ReviewRecord, candidates: ReadonlyMap<string, Passage>) {
  const missing = new Set(candidates.keys());
  for (const finding of record.findings) {
    const passage = candidates.get(finding.passage);
    if (!passage || !missing.delete(finding.passage))
      return `Use each of ${[...candidates.keys()].join(", ")} exactly once`;
    if (finding.relation === "supports" || finding.relation === "contradicts") {
      if (!citation(passage, finding.quote))
        return `Copy the quote from ${finding.passage} verbatim or mark insufficient with an empty quote`;
    } else if (finding.quote !== "") return `Leave the quote empty for ${finding.passage}`;
  }
  if (missing.size) return `Missing passage decisions for ${[...missing].join(", ")}`;
  return null;
}

function missingEvidence(target: Target, evidence: readonly AtomEvidence[], audit: SourceAudit) {
  if (!evidence.length) {
    const gap = audit.alternatives.find((a) => a.relation !== "supports");
    return gap?.reason ?? "The apparent support repeats a quote already in the primary passage.";
  }
  const primaryCounts = usableTier(target.primary.tier, target.claim.kind);
  const sources = primaryCounts ? [target.primary, ...evidence] : evidence;
  const strength = evidenceOf(sources.map(({ link, tier }) => ({ domain: publisher(link), tier })));
  if (meetsBar(strength)) return null;
  if (!primaryCounts && strength.sources < ENOUGH_SOURCES)
    return "A tier 4 explainer cannot establish this fact. Two other independent sources must support it.";
  return "No tier 1 or 2 source confirms the claim.";
}

function weigh(target: Target, candidates: ReadonlyMap<string, Passage>, record: ReviewRecord) {
  const evidence: AtomEvidence[] = [];
  const alternatives: PassageDecision[] = [];
  const seen: Record<AtomEvidence["relation"], string[]> = {
    supports: [target.passage.text],
    contradicts: [],
  };
  for (const [label, passage] of candidates) {
    const finding = record.findings.find((item) => item.passage === label);
    if (!finding) throw new Error("evidence: missing passage decision");
    const { link, tier, origin, passageId, fingerprint } = passage;
    const { relation, reason, quote } = finding;
    const source = { link, tier, origin, passageId, fingerprint };
    if (relation === "insufficient" || relation === "dependent") {
      alternatives.push({ ...source, relation, reason, excerpt: null });
      continue;
    }
    const quoted = citation(passage, quote);
    if (!quoted) throw new Error("evidence: invalid passage quote");
    const excerpt = { quote, start: quoted.start, end: quoted.end };
    const used = seen[relation];
    const problem =
      relation === "supports"
        ? independenceProblem(target.claim.statement, passage.text, quote, used)
        : null;
    if (problem) {
      alternatives.push({ ...source, ...problem, excerpt });
      continue;
    }
    alternatives.push({ ...source, relation, reason, excerpt });
    used.push(passage.text);
    evidence.push({ ...quoted, relation, reason });
  }
  const audit: SourceAudit = { primary: record.primary, reason: record.reason, alternatives };
  return { audit, evidence };
}

function classify(target: Target, candidates: ReadonlyMap<string, Passage>, record: ReviewRecord) {
  const { audit, evidence } = weigh(target, candidates, record);
  const conflict = evidence.find((item) => item.relation === "contradicts");
  if (conflict || record.primary === "contradicts")
    return {
      status: "contradicted",
      reason: conflict?.reason ?? record.reason,
      evidence,
      audit,
    } as const;
  if (record.primary !== "supports")
    return { status: "insufficient", reason: record.reason, evidence: [], audit } as const;
  const gap = missingEvidence(target, evidence, audit);
  if (gap) return { status: "insufficient", reason: gap, evidence: [], audit } as const;
  return { status: "corroborated", reason: record.reason, evidence, audit } as const;
}

function closestWindow(text: string, target: Target) {
  const wanted = new Set(evidenceTerms(target));
  let best = 0;
  let offset = 0;
  for (let start = 0; start < text.length; start += MAX_PASSAGE_CHARS / 2) {
    const words = terms(text.slice(start, start + MAX_PASSAGE_CHARS));
    const overlap = words.filter((word) => wanted.has(word)).length;
    if (overlap > best) {
      best = overlap;
      offset = start;
    }
    if (best === wanted.size) break;
  }
  return offset;
}

function windowFor(passage: Passage, target: Target): Passage {
  if (passage.text.length <= MAX_PASSAGE_CHARS) return passage;
  const { start, end } = target.primary;
  const offset =
    passage === target.passage
      ? Math.max(
          0,
          Math.min(
            passage.text.length - MAX_PASSAGE_CHARS,
            Math.floor((start + end - MAX_PASSAGE_CHARS) / 2),
          ),
        )
      : closestWindow(passage.text, target);
  return { ...passage, offset, text: passage.text.slice(offset, offset + MAX_PASSAGE_CHARS) };
}

function passageBlock(index: number, passage: Passage) {
  const source = wrapUntrusted(
    "passage",
    [
      passage.title?.slice(0, 250) ?? "Untitled",
      publisher(passage.link),
      passage.publishedAt ?? "Undated",
      "",
      passage.text,
    ].join("\n"),
  );
  return promptText`Passage p${index}${source}`;
}

export async function checkEvidence(
  target: Target,
  passages: readonly Passage[],
  meter: Metered,
): Promise<Review> {
  const empty = { status: "insufficient", checkedBy: null, evidence: [], audit: null } as const;
  if (!passages.length) return { ...empty, reason: "No independent eligible passage was found." };
  const windows = [target.passage, ...passages].map((passage) => windowFor(passage, target));
  const candidates = new Map(windows.slice(1).map((passage, index) => [`p${index + 2}`, passage]));
  const { topic, kind, statement, quote } = target.claim;
  const packet = joinPrompt(windows.map((passage, i) => passageBlock(i + 1, passage)));
  try {
    const answer = await askResearch(meter, {
      agent: "atomJudge",
      prompt: "atom-evidence-v1.md",
      values: {
        claim: wrapUntrusted("atoms", JSON.stringify({ topic, kind, statement, quote })),
        passages: packet,
      },
      tool,
      record: reviewRecord,
      retryFeedback: true,
      label: "atom evidence",
      maxTokens: 3000,
      validate: (value) => problem(value, candidates),
    });
    return {
      ...classify(target, candidates, answer.value),
      checkedBy: checkerCompany(meter, "atomJudge", answer.model),
    };
  } catch (error) {
    if (error instanceof BadRecordError)
      return {
        ...empty,
        reason: "The checker twice failed to provide a complete record with exact quotes.",
      };
    if (error instanceof ModelDeclinedError)
      return { ...empty, reason: "The checker declined to review this claim." };
    throw error;
  }
}
