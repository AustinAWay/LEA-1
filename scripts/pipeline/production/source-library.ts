import { readFileSync, realpathSync, statSync } from "node:fs";
import { dirname, isAbsolute, relative, resolve, sep } from "node:path";
import { z } from "zod";
import { SAFE_FETCH_LIMITS } from "../../../src/framework/safe-fetch.ts";
import { inSpanish } from "../../../src/pipeline/language.ts";
import type { SearchHit } from "../../../src/pipeline/model/stand-ins/search.ts";
import { publisher } from "../../../src/pipeline/research/claims/atom-library.ts";
import { terms } from "../../../src/pipeline/research/claims/atom-terms.ts";
import { cleanPageText, fingerprintOf } from "../../../src/pipeline/research/clean.ts";
import { cleanLink, type FetchedPage, readResponse } from "../../../src/pipeline/research/page.ts";
import { searchQuery } from "../../../src/pipeline/research/query.ts";
import type { ResearchDeps } from "../../../src/pipeline/research/session.ts";
import { readJsonFile } from "../../../src/pipeline/run/json-file.ts";

const source = z.strictObject({
  url: z.string().trim().min(1).max(2000),
  file: z.string().min(1).max(1024),
  passages: z.array(z.string().trim().min(1).max(2000)).min(1).max(64).optional(),
});
const library = z.array(source).min(1).max(128);
const MiB = 1024 * 1024;

function fileSize(path: string, limit: number) {
  const info = statSync(path);
  if (!info.isFile() || info.size > limit)
    throw new Error(`sourceLibrary: expected a regular file up to ${limit} bytes at ${path}`);
  return info.size;
}

function localHtml(root: string, file: string) {
  if (isAbsolute(file) || file.split(sep).includes(".."))
    throw new Error("sourceLibrary: file must be relative to the manifest directory");
  const path = realpathSync(resolve(root, file));
  const rel = relative(root, path);
  if (isAbsolute(rel) || rel === ".." || rel.startsWith(`..${sep}`) || !/\.html?$/iu.test(path))
    throw new Error(`sourceLibrary: expected HTML inside the manifest directory for ${file}`);
  return path;
}

function selectParagraphs(page: FetchedPage, passages: string[]) {
  const spanish = inSpanish();
  const key = (text: string) => (spanish ? text.normalize("NFC") : text).toLowerCase();
  const filters = passages.map(key);
  const missing = new Set(filters);
  const selected = page.text.split("\n").filter((line) => {
    const lower = key(line);
    let found = false;
    for (const filter of filters) {
      if (!lower.includes(filter)) continue;
      missing.delete(filter);
      found = true;
    }
    return found;
  });
  if (missing.size)
    throw new Error(
      `sourceLibrary: no matching paragraph at ${page.link} for ${[...missing].join(", ")}`,
    );
  return selected.join("\n");
}

function loadPages(manifest: string) {
  fileSize(manifest, MiB);
  const entries = library.parse(readJsonFile(manifest));
  const root = realpathSync(dirname(manifest));
  const pages = new Map<string, FetchedPage>();
  const originals = new Map<string, string>();
  let remaining = 64 * MiB;
  for (const { url, file, passages } of entries) {
    const link = cleanLink(url);
    if (!link) throw new Error(`sourceLibrary: address refused for ${file}`);
    if (pages.has(link)) throw new Error(`sourceLibrary: duplicate address ${link}`);
    const path = localHtml(root, file);
    remaining -= fileSize(path, Math.min(remaining, SAFE_FETCH_LIMITS.maxBytes));
    const read = readResponse(link, {
      url: link,
      status: 200,
      contentType: "text/html",
      body: readFileSync(path),
    });
    if (read.kind === "unreadable") throw new Error(`sourceLibrary: ${read.reason}`);
    const { page } = read;
    const fingerprint = fingerprintOf(cleanPageText(page.text).text);
    const previous = originals.get(fingerprint);
    if (previous) throw new Error(`sourceLibrary: duplicate page at ${link} and ${previous}`);
    originals.set(fingerprint, link);
    const text = passages ? selectParagraphs(page, passages) : page.text;
    if (!text) throw new Error(`sourceLibrary: no visible text in ${file}`);
    pages.set(link, { ...page, text });
  }
  return pages;
}

function searchIndex(pages: Iterable<FetchedPage>) {
  const index = Array.from(pages, ({ link, title, text }) => ({
    site: publisher(link),
    heading: new Set(terms(title ?? "")),
    body: new Set(terms(text)),
    hit: { url: link, title: title ?? link, text: text.slice(0, 500) },
  }));
  return async (query: string) => {
    const words = terms(searchQuery.parse(query));
    const ranked = index
      .map(({ site, heading, body, hit }) => ({
        site,
        hit,
        score: words.reduce(
          (sum, word) => sum + Number(heading.has(word)) + Number(body.has(word)),
          0,
        ),
      }))
      .filter(({ score }) => score > 0)
      .sort((a, b) => b.score - a.score);
    const seen = new Set<string>();
    const first: SearchHit[] = [];
    const rest: SearchHit[] = [];
    for (const { site, hit } of ranked) {
      (seen.has(site) ? rest : first).push({ ...hit });
      seen.add(site);
    }
    return [...first, ...rest].slice(0, 10);
  };
}

export function sourceLibrary(manifest: string): Pick<ResearchDeps, "search" | "readPage"> {
  const pages = loadPages(manifest);
  return {
    search: searchIndex(pages.values()),
    readPage: async (raw) => {
      const link = cleanLink(raw) ?? "";
      const page = pages.get(link);
      if (page) return { kind: "page", page };
      return { kind: "unreadable", link, reason: "missing from the source library" };
    },
  };
}
