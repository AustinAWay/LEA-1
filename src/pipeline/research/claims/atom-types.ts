import type { Checker } from "../../atoms/deps.ts";
import type { CheckedAtom } from "../../atoms/extract.ts";
import type { AtomBrief, Library, LibrarySource } from "../../atoms/library.ts";
import type { CostEvent } from "../../cost/cost-event.ts";
import type { DroppedPage } from "../session.ts";

export interface AtomClaim
  extends Pick<CheckedAtom, "statement" | "kind" | "quote" | "passageId" | "madeBy"> {
  readonly id: string;
  readonly topic: string;
  readonly embedding?: readonly number[];
  readonly topicPassages?: readonly string[];
}

export interface AtomSource extends LibrarySource {
  readonly fetchedAt?: string | null;
  readonly fingerprint?: string;
  readonly suspectPassageIds?: ReadonlySet<string>;
}

export interface AtomResearchLimits {
  readonly maxSearches: number;
  readonly maxPages: number;
}

export interface AtomResearchInput {
  readonly brief: AtomBrief;
  readonly library: Library;
  readonly sources: ReadonlyMap<string, AtomSource>;
  readonly claims: readonly AtomClaim[];
  readonly limits?: Partial<AtomResearchLimits>;
}

export interface AtomCitation {
  readonly origin: "library" | "search";
  readonly sourceId: string;
  readonly passageId: string;
  readonly link: string;
  readonly title: string | null;
  readonly tier: number;
  readonly publishedAt: string | null;
  readonly fetchedAt: string | null;
  readonly fingerprint: string;
  readonly quote: string;
  readonly start: number;
  readonly end: number;
}

export interface AtomEvidence extends AtomCitation {
  readonly relation: "supports" | "contradicts";
  readonly reason: string;
}

export interface PassageDecision
  extends Pick<AtomCitation, "passageId" | "link" | "origin" | "fingerprint" | "tier"> {
  readonly relation:
    | "supports"
    | "contradicts"
    | "insufficient"
    | "dependent"
    | "duplicate"
    | "incomplete";
  readonly reason: string;
  readonly excerpt: Pick<AtomCitation, "quote" | "start" | "end"> | null;
}

export interface SourceAudit {
  readonly primary: "supports" | "contradicts" | "insufficient";
  readonly reason: string;
  readonly alternatives: readonly PassageDecision[];
}

export interface AtomResearch extends Pick<AtomClaim, "id" | "topic" | "statement" | "kind"> {
  readonly status: "corroborated" | "contradicted" | "insufficient";
  readonly primary: AtomCitation | null;
  readonly evidence: readonly AtomEvidence[];
  readonly audit: SourceAudit | null;
  readonly reason: string;
  readonly queries: readonly string[];
  readonly checkedBy: Checker | null;
}

export interface AtomResearchRun {
  readonly atoms: readonly AtomResearch[];
  readonly costs: readonly CostEvent[];
  readonly trace: {
    readonly limits: AtomResearchLimits;
    readonly searches: number;
    readonly fetched: readonly string[];
    readonly dropped: readonly DroppedPage[];
    readonly checked: number;
  };
}
