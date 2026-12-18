import { meter } from "../../atoms/deps.ts";
import type { ResearchDeps } from "../session.ts";
import { checkEvidence } from "./atom-check.ts";
import { admittedLibrary, citation, passageIndex, type Target } from "./atom-library.ts";
import type { AtomClaim, AtomResearch, AtomResearchInput, AtomResearchRun } from "./atom-types.ts";
import { followUp, limitsFor, mapResearch, queriesFor } from "./atom-web.ts";

function claimKey({ topic, statement, kind, passageId, quote, madeBy, topicPassages }: AtomClaim) {
  return JSON.stringify([topic, statement, kind, passageId, quote, madeBy, topicPassages]);
}

function unreviewed({ id, kind }: AtomClaim): AtomResearch {
  return {
    id,
    kind,
    topic: "",
    statement: "",
    status: "insufficient",
    checkedBy: null,
    primary: null,
    audit: null,
    evidence: [],
    queries: [],
    reason: "The claim or its exact primary quote could not be admitted for public research.",
  };
}

export async function researchAtoms(
  input: AtomResearchInput,
  deps: ResearchDeps,
): Promise<AtomResearchRun> {
  deps.signal?.throwIfAborted();
  const metered = meter(deps);
  const library = admittedLibrary(input);
  const ids = new Set<string>();
  const targets = new Map<string, Target>();
  for (const claim of input.claims) {
    if (!claim.id.trim() || ids.has(claim.id))
      throw new Error("researchAtoms: missing or duplicate claim id");
    ids.add(claim.id);
    const passage = library.passages.get(claim.passageId);
    if (!passage || claim.madeBy === "owner") continue;
    const planned = queriesFor(claim);
    if (!planned) continue;
    const primary = citation(passage, claim.quote);
    if (!primary) continue;
    if (claim.madeBy === deps.choice.atomJudge.vendor)
      throw new Error("researchAtoms: each claim requires a checker independent of its writer");
    targets.set(claimKey(claim), { claim, passage, primary, planned });
  }

  const work = [...targets.values()];
  const limits = limitsFor(work.length, input.limits);
  const web = await followUp({ targets: work, brief: input.brief, library, limits }, deps, metered);
  const select = passageIndex([...library.passages.values(), ...web.passages]);
  const reviews = await mapResearch(
    web.requests,
    deps.signal,
    async ({ target, queries, hits }) => {
      const { claim, primary } = target;
      const result = await checkEvidence(target, select(target, hits), metered);
      return [claimKey(claim), { ...result, queries, primary }] as const;
    },
  );
  const byClaim = new Map(reviews);
  const atoms = input.claims.map((claim): AtomResearch => {
    const { id, topic, statement, kind } = claim;
    const review = byClaim.get(claimKey(claim));
    return review ? { id, topic, statement, kind, ...review } : unreviewed(claim);
  });
  const checked = reviews.filter(([, result]) => result.checkedBy !== null).length;
  return { atoms, costs: metered.costs, trace: { limits, ...web.trace, checked } };
}
