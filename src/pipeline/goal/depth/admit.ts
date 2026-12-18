import type { DraftMap } from "../../atoms/mapping/stages.ts";
import { inSpanish } from "../../language.ts";
import { publisher, usableTier } from "../../research/claims/atom-library.ts";
import type { AtomClaim, AtomResearchRun, AtomSource } from "../../research/claims/atom-types.ts";
import { supportFor } from "../../research/claims/support.ts";
import type { ResearchRun } from "../../research/session.ts";

type Topic = DraftMap["topics"][number];

export function sourcesFor(research: ResearchRun) {
  const sources = new Map<string, AtomSource>();
  for (const source of research.sources) {
    const { link, title, tier, publishedAt, fetchedAt, fingerprint } = source;
    if (sources.has(link)) throw new Error(`sourcesFor: duplicate source ${link}`);
    const suspectPassageIds = new Set(
      source.passages.flatMap((p, i) => (p.suspect ? [`${link}#${i}`] : [])),
    );
    sources.set(link, {
      id: link,
      link,
      title,
      tier,
      origin: "web",
      publishedAt,
      fetchedAt,
      fingerprint,
      suspectPassageIds,
    });
  }
  return sources;
}

export function claimsFor(topics: readonly Topic[]): AtomClaim[] {
  return topics.flatMap((t) =>
    t.made.heldOut !== null
      ? []
      : t.atoms.flatMap((a) => {
          if (a.status === "dropped") return [];
          const { id, statement, kind, quote, passageId, madeBy, embedding } = a;
          const claim = {
            id,
            topic: t.draft.name,
            statement,
            kind,
            quote,
            passageId,
            madeBy,
            embedding,
          };
          return [inSpanish() ? { ...claim, topicPassages: t.draft.evidence } : claim];
        }),
  );
}

export function extractionRecord(draft: DraftMap) {
  return {
    format: "fine-atoms-v1",
    topics: draft.topics.map((t) => ({
      id: t.id,
      name: t.draft.name,
      learnerCan: t.draft.learnerCan,
      type: t.draft.type,
      packet: t.made.packet,
      refused: t.made.refused,
      heldOut: t.made.heldOut,
      requests: t.made.requests,
      atoms: t.atoms.map(({ embedding: _embedding, ...atom }) => atom),
    })),
    dropped: draft.topicMap.dropped,
    requests: draft.topicMap.researchRequests,
  };
}

type Review = AtomResearchRun["atoms"][number];

function assertConsistent(a: Topic["atoms"][number], review: Review) {
  if (
    review.statement !== a.statement ||
    review.kind !== a.kind ||
    review.primary?.passageId !== a.passageId ||
    review.primary.quote !== a.quote ||
    !review.checkedBy ||
    review.audit?.primary !== "supports" ||
    review.checkedBy === a.madeBy ||
    !review.evidence.length ||
    review.evidence.some((c) => c.relation !== "supports")
  )
    throw new Error(`admit: inconsistent review for ${a.id}`);
}

function supportingPublishers(review: Review) {
  if (!review.primary || !review.audit) return 0;
  const sources = [
    ...(review.audit.primary === "supports" && usableTier(review.primary.tier, review.kind)
      ? [review.primary]
      : []),
    ...review.audit.alternatives.filter(
      (e) => e.relation === "supports" && usableTier(e.tier, review.kind),
    ),
  ];
  return new Set(sources.map((e) => publisher(e.link))).size;
}

function refusedByExtractor(a: Topic["atoms"][number]) {
  return a.status !== "kept" && a.status !== "fixed";
}

function strength(review: Review, minimum: number) {
  if (!review.primary || review.status !== "corroborated") return null;
  return supportFor(review.kind, [review.primary, ...review.evidence], minimum);
}

function gap(review: Review, minimum: number, requireBackup: boolean) {
  const support = strength(review, minimum);
  if (!support?.strong.length) return "No eligible tier 1 or 2 publisher supports this claim";
  if (!support.sufficient)
    return `${support.publishers.length} of ${minimum} required publishers support this claim`;
  if (requireBackup && support.removalsToFail === 1)
    return "Removing one publisher would leave insufficient evidence";
  return null;
}

export function admit(
  topics: readonly Topic[],
  evidence: AtomResearchRun,
  minPublishers = 2,
  requireBackup = false,
) {
  const reviews = new Map(evidence.atoms.map((review) => [review.id, review]));
  const seen = new Set<string>();
  const accepted = new Set<string>();
  const excluded: { id: string; reason: string }[] = [];
  const verified = topics.map((t) => {
    const atoms = t.atoms.filter((a) => {
      if (seen.has(a.id)) throw new Error(`admit: duplicate extracted atom ${a.id}`);
      seen.add(a.id);
      const review = reviews.get(a.id);
      if (t.made.heldOut !== null || refusedByExtractor(a)) {
        excluded.push({ id: a.id, reason: t.made.heldOut ?? a.status });
        return false;
      }
      if (review?.status !== "corroborated") {
        excluded.push({ id: a.id, reason: review?.status ?? "missing" });
        return false;
      }
      assertConsistent(a, review);
      const reason = gap(review, minPublishers, requireBackup);
      if (reason) {
        excluded.push({ id: a.id, reason });
        return false;
      }
      accepted.add(a.id);
      return true;
    });
    const heldOut = atoms.length
      ? null
      : (t.made.heldOut ?? "No independently supported atom remains");
    return { ...t, atoms, made: { ...t.made, atoms, heldOut } };
  });
  if (reviews.size !== evidence.atoms.length || [...reviews.keys()].some((id) => !seen.has(id)))
    throw new Error("admit: duplicate or unknown evidence IDs");
  return { topics: verified, accepted, excluded, minPublishers, requireBackup };
}

export function evidenceRecord(evidence: AtomResearchRun, admitted: ReturnType<typeof admit>) {
  const { atoms, trace } = evidence;
  const domains = atoms.map((a) => [
    ...(a.primary ? [publisher(a.primary.link)] : []),
    ...a.evidence.map((e) => publisher(e.link)),
  ]);
  const publishers = new Set(domains.flat());
  const strengths = atoms.map((a) => strength(a, admitted.minPublishers));
  const decisions = atoms.flatMap((a) => a.audit?.alternatives ?? []);
  return {
    format: "atom-evidence-v1",
    summary: {
      researched: atoms.length,
      alternativesReviewed: decisions.length,
      alternativePublishers: new Set(decisions.map((d) => publisher(d.link))).size,
      dependent: decisions.filter((d) => d.relation === "dependent" || d.relation === "duplicate")
        .length,
      inconclusive: decisions.filter((d) => d.relation === "insufficient").length,
      incompleteQuotes: decisions.filter((d) => d.relation === "incomplete").length,
      searched: atoms.filter((a) => a.queries.length > 0).length,
      minPublishers: admitted.minPublishers,
      requireBackup: admitted.requireBackup,
      survivesAnySingleLoss: atoms.filter(
        (a, i) => admitted.accepted.has(a.id) && (strengths[i]?.removalsToFail ?? 0) > 1,
      ).length,
      belowMinimum: strengths.filter((s) => s && !s.sufficient).length,
      withoutBackup: strengths.filter((s) => s?.removalsToFail === 1).length,
      corroborated: atoms.filter((a) => a.status === "corroborated").length,
      contradicted: atoms.filter((a) => a.status === "contradicted").length,
      insufficient: atoms.filter((a) => a.status === "insufficient").length,
      admitted: admitted.accepted.size,
      publishers: publishers.size,
    },
    trace,
    atoms: atoms.map((a, i) => ({
      ...a,
      publishers: new Set(domains[i]).size,
      supportingPublishers: strengths[i]?.publishers.length ?? supportingPublishers(a),
      support: strengths[i],
      admitted: admitted.accepted.has(a.id),
    })),
    excluded: admitted.excluded,
  };
}
