import { hasVisibleEvidence } from "../../../../contracts/course/visible-evidence.ts";
import { compareText, openPassages } from "../../atoms/library.ts";
import { cosine } from "../../atoms/packet.ts";
import { cleanPageText, fingerprintOf } from "../clean.ts";
import { STRONG_TIER } from "../ladder.ts";
import { cleanLink, domainOf, isVideoPage } from "../page.ts";
import { evidenceTerms, terms } from "./atom-terms.ts";
import type { AtomCitation, AtomClaim, AtomResearchInput } from "./atom-types.ts";

export const MAX_PASSAGE_CHARS = 6000;

export interface Passage extends Omit<AtomCitation, "quote" | "start" | "end"> {
  readonly text: string;
  readonly offset: number;
  readonly pageHash: string;
  readonly embedding: readonly number[] | null;
}

export interface Target {
  readonly claim: AtomClaim;
  readonly planned: readonly string[];
  readonly passage: Passage;
  readonly primary: AtomCitation;
}

const TWO_PART_SUFFIX = /^(ac|co|com|edu|gov|net|org)\.[a-z]{2}$/u;

export function publisher(link: string) {
  const name = domainOf(link).split(".");
  const suffix = name.slice(-2).join(".");
  return TWO_PART_SUFFIX.test(suffix) ? name.slice(-3).join(".") : suffix;
}

export function usableTier(tier: number, kind: AtomClaim["kind"]) {
  return (
    [1, 2, 3].includes(tier) || (tier === 4 && (kind === "example" || kind === "misconception"))
  );
}

export interface Corpus {
  readonly passages: ReadonlyMap<string, Passage>;
  readonly links: ReadonlySet<string>;
  readonly fingerprints: ReadonlySet<string>;
}

function catalog({ library, sources }: AtomResearchInput) {
  const blocked = new Set([...library.sealedSourceIds].flatMap((id) => cleanLink(id) ?? []));
  const links = new Set(blocked);
  const fingerprints = new Set<string>();
  for (const [id, source] of sources) {
    const link = source.link && cleanLink(source.link);
    if (link) links.add(link);
    if (source.fingerprint) fingerprints.add(source.fingerprint);
    if (source.origin === "web" && !library.sealedSourceIds.has(id)) continue;
    if (link) blocked.add(link);
    if (source.fingerprint) blocked.add(source.fingerprint);
  }
  return { links, fingerprints, blocked };
}

function publicSources(sources: AtomResearchInput["sources"], blocked: ReadonlySet<string>) {
  const admitted = new Map<
    string,
    Pick<Passage, "link" | "tier" | "title" | "publishedAt" | "fetchedAt" | "pageHash">
  >();
  for (const [id, source] of sources) {
    const { tier, title, publishedAt } = source;
    if (
      source.id !== id ||
      source.origin !== "web" ||
      tier === null ||
      ![1, 2, 3, 4].includes(tier)
    )
      continue;
    const link = source.link && cleanLink(source.link);
    if (!link || isVideoPage(link) || cleanPageText(title ?? "").suspect) continue;
    const pageHash = source.fingerprint ?? link;
    if (blocked.has(link) || blocked.has(pageHash)) continue;
    admitted.set(id, {
      link,
      tier,
      title,
      publishedAt,
      fetchedAt: source.fetchedAt ?? null,
      pageHash,
    });
  }
  return admitted;
}

export function admittedLibrary(input: AtomResearchInput): Corpus {
  const { links, fingerprints, blocked } = catalog(input);
  const sources = publicSources(input.sources, blocked);
  const passages = new Map<string, Passage>();
  for (const passage of openPassages(input.library)) {
    const source = sources.get(passage.sourceId);
    if (!source || source.tier !== passage.tier) continue;
    if (
      input.sources.get(passage.sourceId)?.suspectPassageIds?.has(passage.id) ||
      cleanPageText(passage.text).suspect
    )
      continue;
    if (passages.has(passage.id)) throw new Error("researchAtoms: duplicate passage id");
    passages.set(passage.id, {
      ...source,
      origin: "library",
      sourceId: passage.sourceId,
      passageId: passage.id,
      text: passage.text,
      offset: 0,
      embedding: passage.embedding,
      fingerprint: fingerprintOf(passage.text),
    });
  }
  return { passages, links, fingerprints };
}

export function citation(passage: Passage, quote: string): AtomCitation | null {
  const at = passage.text.indexOf(quote);
  if (at < 0 || quote.length > MAX_PASSAGE_CHARS || !hasVisibleEvidence(quote)) return null;
  const { text: _text, offset, pageHash: _pageHash, embedding: _embedding, ...source } = passage;
  const start = offset + at;
  return { ...source, quote, start, end: start + quote.length };
}

const normalized = (text: string) =>
  text
    .normalize("NFKC")
    .toLowerCase()
    .replace(/[\s\p{P}]+/gu, " ")
    .trim();

export function containsQuote(text: string, quote: string) {
  return normalized(text).includes(normalized(quote));
}

export const MAX_CHECKED_PASSAGES = 6;
const SHORTLIST = 96;
const SEMANTIC_WEIGHT = 0.4;

interface Entry {
  readonly page: Passage;
  readonly site: string;
}

type Weights = Map<Entry, number>;

function lexicalScores(
  terms: readonly string[],
  postings: ReadonlyMap<string, Entry[]>,
  count: number,
) {
  const scores: Weights = new Map();
  let total = 0;
  for (const term of terms) {
    const entries = postings.get(term) ?? [];
    const weight = Math.log(1 + count / (entries.length + 1));
    total += weight;
    for (const entry of entries) scores.set(entry, (scores.get(entry) ?? 0) + weight);
  }
  for (const [entry, weight] of scores) scores.set(entry, weight / total);
  return scores;
}

function diverse<T extends Entry>(ranked: T[], limit: number) {
  if (ranked.length <= limit) return ranked;
  const anchors = [
    ranked.find(({ page }) => page.origin === "library"),
    ranked.find(({ page }) => page.origin === "search"),
    ranked.find(({ page }) => page.tier <= STRONG_TIER),
  ];
  const chosen = new Set<T>();
  for (const entry of anchors) if (entry) chosen.add(entry);
  for (const entry of ranked) {
    if (chosen.size === limit) break;
    chosen.add(entry);
  }
  return ranked.filter((entry) => chosen.has(entry));
}

function shortlist(target: Target, matches: Weights, hits: ReadonlySet<string>) {
  const site = publisher(target.primary.link);
  const options = [...matches]
    .filter(
      ([{ page, site: candidate }]) =>
        candidate !== site &&
        page.pageHash !== target.passage.pageHash &&
        page.fingerprint !== target.passage.fingerprint &&
        usableTier(page.tier, target.claim.kind),
    )
    .map(([entry, weight]) => ({ ...entry, score: weight + (hits.has(entry.page.link) ? 0.2 : 0) }))
    .sort(
      (a, b) =>
        b.score - a.score || a.page.tier - b.page.tier || compareText(a.page.link, b.page.link),
    );
  const counts = new Map<string, number>();
  const balanced = options.filter(({ site }) => {
    const count = counts.get(site) ?? 0;
    counts.set(site, count + 1);
    return count < MAX_CHECKED_PASSAGES;
  });
  return diverse(balanced, SHORTLIST);
}

function rank(options: ReturnType<typeof shortlist>, vector: AtomClaim["embedding"]) {
  return options
    .map(({ page, site, score }) => {
      const similarity =
        vector?.length && page.embedding?.length === vector.length
          ? cosine(vector, page.embedding)
          : 0;
      return { page, site, relevance: score + SEMANTIC_WEIGHT * Math.max(0, similarity) };
    })
    .filter(({ relevance }) => relevance > 0)
    .sort(
      (a, b) =>
        b.relevance - a.relevance ||
        a.page.tier - b.page.tier ||
        compareText(b.page.publishedAt ?? "", a.page.publishedAt ?? "") ||
        compareText(a.page.link, b.page.link) ||
        compareText(a.page.passageId, b.page.passageId),
    );
}

function distinct(ranked: readonly Entry[]) {
  const chosen: Entry[] = [];
  const seen = new Set<string>();
  for (const { page, site } of ranked) {
    const keys = [site, page.fingerprint, page.pageHash];
    if (keys.some((key) => seen.has(key))) continue;
    for (const key of keys) seen.add(key);
    chosen.push({ page, site });
  }
  return diverse(chosen, MAX_CHECKED_PASSAGES).map(({ page }) => page);
}

function includeLinked(matches: Weights, claim: AtomClaim, byId: ReadonlyMap<string, Entry>) {
  for (const id of new Set(claim.topicPassages)) {
    const linked = byId.get(id);
    if (linked) matches.set(linked, (matches.get(linked) ?? 0) + SEMANTIC_WEIGHT);
  }
}

export function passageIndex(passages: readonly Passage[]) {
  const postings = new Map<string, Entry[]>();
  const byId = new Map<string, Entry>();
  const leads = new Map<string, Entry>();
  const embedded: Entry[] = [];
  for (const page of passages) {
    const entry = { page, site: publisher(page.link) };
    if (page.origin === "library") byId.set(page.passageId, entry);
    if (!leads.has(page.link)) leads.set(page.link, entry);
    if (page.embedding?.length) embedded.push(entry);
    for (const term of terms(page.text)) {
      const matches = postings.get(term) ?? [];
      matches.push(entry);
      postings.set(term, matches);
    }
  }
  return (target: Target, hits: ReadonlySet<string>) => {
    const matches = lexicalScores(evidenceTerms(target), postings, passages.length);
    includeLinked(matches, target.claim, byId);
    for (const link of hits) {
      const first = leads.get(link);
      if (first && !matches.has(first)) matches.set(first, 0);
    }
    if (target.claim.embedding?.length && matches.size < MAX_CHECKED_PASSAGES) {
      for (const entry of embedded) {
        matches.set(entry, matches.get(entry) ?? 0);
      }
    }
    return distinct(rank(shortlist(target, matches, hits), target.claim.embedding));
  };
}
