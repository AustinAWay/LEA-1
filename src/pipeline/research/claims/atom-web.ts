import { BadRecordError, ModelDeclinedError } from "../../atoms/ask.ts";
import type { Metered } from "../../atoms/deps.ts";
import { findWebAddresses } from "../../gates/output-screen.ts";
import { inSpanish } from "../../language.ts";
import { queryKey } from "../../model/stand-ins/search.ts";
import { mapPool } from "../../run/pool.ts";
import { searchTool } from "../../tools/services.ts";
import { type GradeInput, gradePage } from "../agents.ts";
import { cleanPageText, fingerprintOf, splitPassages, unreadableReason } from "../clean.ts";
import { cleanLink, isVideoPage } from "../page.ts";
import { MAX_QUERY_LENGTH, searchQuery } from "../query.ts";
import type { DroppedPage, ResearchDeps } from "../session.ts";
import {
  type Corpus,
  MAX_CHECKED_PASSAGES,
  MAX_PASSAGE_CHARS,
  type Passage,
  publisher,
  type Target,
} from "./atom-library.ts";
import { queryTerms } from "./atom-terms.ts";
import type { AtomClaim, AtomResearchInput, AtomResearchLimits } from "./atom-types.ts";

const PARALLEL_CALLS = 4;
const RESULTS_PER_SEARCH = 10;
const QUERIES_PER_CLAIM = 2;
const PAGES_PER_CLAIM = MAX_CHECKED_PASSAGES;

export function limitsFor(
  count: number,
  limits: Partial<AtomResearchLimits> = {},
): AtomResearchLimits {
  const caps = {
    maxSearches: limits.maxSearches ?? count * QUERIES_PER_CLAIM,
    maxPages: limits.maxPages ?? count * PAGES_PER_CLAIM,
  };
  for (const [name, value] of Object.entries(caps))
    if (!Number.isSafeInteger(value) || value < 0)
      throw new Error(`researchAtoms rejected ${name}. Supply a nonnegative safe integer.`);
  return caps;
}

export async function mapResearch<T, R>(
  items: readonly T[],
  signal: AbortSignal | undefined,
  run: (item: T) => Promise<R>,
) {
  const results = await mapPool(items, PARALLEL_CALLS, async (item) => {
    signal?.throwIfAborted();
    return run(item);
  });
  signal?.throwIfAborted();
  return results;
}

function publicTerms(text: string) {
  if (
    text.length > MAX_PASSAGE_CHARS ||
    !text.trim() ||
    cleanPageText(text).suspect ||
    findWebAddresses(text).length
  )
    return null;
  for (let start = 0; start < text.length; start += MAX_QUERY_LENGTH / 2) {
    if (!searchQuery.safeParse(text.slice(start, start + MAX_QUERY_LENGTH)).success) return null;
    if (start + MAX_QUERY_LENGTH >= text.length) break;
  }
  return queryTerms(text);
}

export function queriesFor({ statement, topic }: AtomClaim) {
  const subject = publicTerms(topic);
  const words = publicTerms(statement);
  if (!words || !subject) return null;
  const datesAndValues = words.filter((word) => /\p{N}/u.test(word));
  const focus = [
    ...new Set([...subject.slice(0, 4), ...words.slice(0, 8), ...datesAndValues, ...words]),
  ].slice(0, 18);
  const spanish = inSpanish();
  const challenge = spanish
    ? "excepciones limitaciones evidencia"
    : "exceptions limitations evidence";
  while (focus.join(" ").length + challenge.length + 1 > MAX_QUERY_LENGTH) focus.pop();
  if (!words.some((word) => focus.includes(word))) return [];
  return [spanish ? "referencia" : "reference", challenge].flatMap((suffix) => {
    const result = searchQuery.safeParse(`${focus.join(" ")} ${suffix}`);
    return result.success ? [queryKey(result.data)] : [];
  });
}

function interleave(rows: readonly (readonly string[])[], width: number) {
  const result = new Set<string>();
  for (let i = 0; i < width; i++) {
    for (const row of rows) {
      const value = row[i];
      if (value) result.add(value);
    }
  }
  return [...result];
}

function newPages(hits: ReadonlySet<string>, known: ReadonlySet<string>, target: Target) {
  const seen = new Set([publisher(target.primary.link)]);
  const pages: string[] = [];
  for (const link of hits) {
    const domain = publisher(link);
    if (known.has(link) || seen.has(domain)) continue;
    seen.add(domain);
    pages.push(link);
    if (pages.length === PAGES_PER_CLAIM) break;
  }
  return pages;
}

interface VettedPage {
  readonly link: string;
  readonly fingerprint: string;
  readonly passages: readonly Passage[];
}

async function grade(brief: AtomResearchInput["brief"], page: GradeInput, meter: Metered) {
  try {
    return await gradePage(
      brief,
      {
        ...page,
        title: page.title?.slice(0, 250) ?? null,
        text: page.text.slice(0, MAX_PASSAGE_CHARS),
      },
      meter,
    );
  } catch (error) {
    if (error instanceof BadRecordError || error instanceof ModelDeclinedError) return null;
    throw error;
  }
}

async function read(
  link: string,
  known: ReadonlySet<string>,
  brief: AtomResearchInput["brief"],
  deps: ResearchDeps,
  meter: Metered,
): Promise<VettedPage | DroppedPage> {
  deps.signal?.throwIfAborted();
  const fetched = await deps.readPage(link);
  deps.signal?.throwIfAborted();
  if (fetched.kind === "unreadable") return { link, reason: fetched.reason };
  if (cleanLink(fetched.page.link) !== link)
    return { link, reason: "The page address does not match." };
  const { title, publishedAt } = fetched.page;
  const { text, suspect } = cleanPageText(fetched.page.text);
  if (suspect || cleanPageText(title ?? "").suspect)
    return { link, reason: "The page contains hidden text or a suspected instruction." };
  const problem = unreadableReason(text);
  if (problem) return { link, reason: problem };
  const fingerprint = fingerprintOf(text);
  if (known.has(fingerprint)) return { link, reason: "A copy of a known page." };
  const verdict = await grade(brief, { link, title, publishedAt, text }, meter);
  if (!verdict) return { link, reason: "The source grader could not assess the page." };
  if (!verdict.relevant || verdict.tier === "none")
    return {
      link,
      reason: !verdict.relevant ? "Outside the course scope." : "Below the trust ladder.",
    };
  const tier = Number(verdict.tier);
  const fetchedAt =
    deps.now?.().toISOString() ?? (deps.driver === "recorded" ? null : new Date().toISOString());
  const passages = splitPassages(text).flatMap((item, index): Passage[] =>
    item.suspect
      ? []
      : [
          {
            origin: "search",
            sourceId: link,
            passageId: `${link}#${index}`,
            link,
            title,
            tier,
            publishedAt,
            fetchedAt,
            text: item.text,
            offset: 0,
            pageHash: fingerprint,
            embedding: null,
            fingerprint: fingerprintOf(item.text),
          },
        ],
  );
  if (!passages.length) return { link, reason: "No readable passage was available." };
  return { link, fingerprint, passages };
}

interface SearchPlan {
  readonly targets: readonly Target[];
  readonly library: Corpus;
  readonly brief: AtomResearchInput["brief"];
  readonly limits: AtomResearchLimits;
}

export async function followUp(
  { targets, library, brief, limits }: SearchPlan,
  deps: ResearchDeps,
  meter: Metered,
) {
  const search = searchTool(
    deps.layer,
    (query, record) => {
      deps.signal?.throwIfAborted();
      return deps.search(query, record);
    },
    (event) => meter.costs.push(event),
    { agent: "searcher", stage: "2" },
  );
  const plans = limits.maxPages ? targets.map(({ planned }) => planned) : [];
  const selected = interleave(plans, QUERIES_PER_CLAIM).slice(0, limits.maxSearches);
  const results = new Map(
    await mapResearch(selected, deps.signal, async (query) => {
      const hits = await search(query);
      const links = hits.slice(0, RESULTS_PER_SEARCH).flatMap((hit) => {
        const link = cleanLink(hit.url);
        return link && !isVideoPage(link) ? [link] : [];
      });
      return [query, links] as const;
    }),
  );
  const requests = targets.map((target) => {
    const queries = target.planned.filter((query) => results.has(query));
    const hits = new Set(
      interleave(
        queries.map((query) => results.get(query) ?? []),
        RESULTS_PER_SEARCH,
      ),
    );
    return { target, queries, hits };
  });
  const links = requests.map(({ target, hits }) => newPages(hits, library.links, target));
  const fetched = interleave(links, PAGES_PER_CLAIM).slice(0, limits.maxPages);
  const reads = await mapResearch(fetched, deps.signal, (link) =>
    read(link, library.fingerprints, brief, deps, meter),
  );
  const fingerprints = new Set<string>();
  const passages: Passage[] = [];
  const dropped: DroppedPage[] = [];
  for (const page of reads) {
    if ("reason" in page) dropped.push(page);
    else if (fingerprints.has(page.fingerprint))
      dropped.push({ link: page.link, reason: "A copy of a known page." });
    else {
      fingerprints.add(page.fingerprint);
      passages.push(...page.passages);
    }
  }
  return { passages, requests, trace: { searches: selected.length, fetched, dropped } };
}
