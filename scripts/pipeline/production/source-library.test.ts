import { mkdirSync, mkdtempSync, rmSync, symlinkSync, truncateSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, it, onTestFinished } from "vitest";
import { withContentLanguage } from "../../../src/pipeline/language.ts";
import {
  captureWeb,
  parseWebRecording,
  recordedWeb,
  serializeWebRecording,
} from "../../../src/pipeline/research/fixtures/web.ts";
import { sourceLibrary } from "./source-library.ts";

const url = "https://example.org/study";
const entry = { url, file: "study.html" };
const html = [
  '<title>Working memory</title><meta name="date" content="2024-06-09">',
  "<nav>Guide</nav><p>Keep the <em>first</em> number in mind.</p>",
  "<p>Directions for volunteers.</p><p>Use it in the next step &amp; check the result.</p>",
  "<p hidden>Unpublished notes.</p>",
].join("");

function fixture() {
  const dir = mkdtempSync(join(tmpdir(), "source-library-"));
  onTestFinished(() => rmSync(dir, { recursive: true, force: true }));
  const root = join(dir, "sources");
  mkdirSync(root);
  const manifest = join(root, "manifest.json");
  writeFileSync(join(root, entry.file), html);
  return {
    root,
    load: (data: unknown) => {
      writeFileSync(manifest, JSON.stringify(data));
      return sourceLibrary(manifest);
    },
  };
}

it("replays the selected original paragraphs and canonical page identity after the HTML changes", async () => {
  const { root, load } = fixture();
  const { search, readPage } = load([
    { ...entry, url: `${url}/?utm_source=a#section`, passages: ["NEXT STEP", "first", "in mind"] },
  ]);
  writeFileSync(join(root, entry.file), "<p>Replacement content.</p>");
  const web = captureWeb(search, readPage);
  const text = "Keep the first number in mind.\nUse it in the next step & check the result.";
  const hits = [{ url, title: "Working memory", text }];
  const read = {
    kind: "page",
    page: { link: url, title: "Working memory", text, publishedAt: "2024-06-09" },
  };
  expect(await web.search("working MEMORY")).toEqual(hits);
  expect(await web.search("volunteers")).toEqual([]);
  expect(await web.readPage(`${url}#section`)).toEqual(read);
  const saved = recordedWeb(parseWebRecording(serializeWebRecording(web.recording())));
  expect(await saved.search("working memory")).toEqual(hits);
  expect(await saved.readPage(url)).toEqual(read);
});

it("ranks relevant results first and prioritizes distinct publishers across subdomains", async () => {
  const { root, load } = fixture();
  const other = { url: "https://example.net/study", file: "other.htm" };
  const sibling = { url: "https://research.example.org/number", file: "number.html" };
  writeFileSync(join(root, other.file), "<p>Working together.</p>");
  writeFileSync(join(root, sibling.file), "<p>Working memory.</p>");
  const lib = load([sibling, other, entry]);
  const hits = await lib.search("working memory number");
  expect(hits.map((hit) => hit.url)).toEqual([entry.url, other.url, sibling.url]);
  expect(hits[1]?.title).toEqual(other.url);
  expect(await lib.search("Guide unpublished")).toEqual([]);
  expect(await lib.readPage("https://missing.example.org/")).toMatchObject({ kind: "unreadable" });
  expect(await lib.readPage("http://localhost")).toMatchObject({ kind: "unreadable", link: "" });
  await expect(lib.search("student@example.org")).rejects.toThrow();
});

it("matches Spanish search terms without altering the selected source text", async () => {
  const { root, load } = fixture();
  const spanish = { url: "https://example.org/maiz", file: "maiz.html" };
  const other = { url: "https://archive.org/other", file: "other.html" };
  const text = "El maíz se cultivó en las tierras de la región durante años.";
  writeFileSync(join(root, spanish.file), `<p>${text}</p><p>Notas ajenas al tema.</p>`);
  writeFileSync(join(root, other.file), "<p>El clima de la región durante el verano.</p>");
  await withContentLanguage("es", async () => {
    const lib = load([entry, other, { ...spanish, passages: ["MAÍZ".normalize("NFD")] }]);
    expect(await lib.search("el maiz de la")).toEqual([
      { url: spanish.url, title: spanish.url, text },
    ]);
    expect(await lib.search("anos")).toEqual([]);
    expect(await lib.search("ajenas")).toEqual([]);
    expect(await lib.search("working memory")).toMatchObject([{ url }]);
    expect(await lib.readPage(spanish.url)).toMatchObject({ kind: "page", page: { text } });
    await expect(lib.search("alumno＠escuela.org")).rejects.toThrow();
    await expect(lib.search("documento 12345678Z")).rejects.toThrow();
  });
  expect(await load([spanish]).search("maiz")).toEqual([]);
});

it("rejects fabricated passages, ambiguous addresses and malformed source data", () => {
  const { load } = fixture();
  expect(() => load([{ ...entry, passages: ["next step", "an invented quotation"] }])).toThrow(
    /an invented quotation/,
  );
  expect(() => load([entry, { ...entry, url: `${url}/#fragment` }])).toThrow(/duplicate address/);
  expect(() => load([{ ...entry, url: "https://127.0.0.1/" }])).toThrow(/address refused/);
  expect(() => load([{ ...entry, passages: [] }])).toThrow();
  expect(() => load([{ ...entry, text: "not an HTML file" }])).toThrow();
  expect(() => load([])).toThrow();
});

it("refuses to treat different excerpts of the same page as independent publications", () => {
  const { root, load } = fixture();
  writeFileSync(join(root, "copy.html"), html.replace("Working memory", "Another title"));
  expect(() =>
    load([
      { ...entry, passages: ["first"] },
      { file: "copy.html", url: "https://example.org/copy", passages: ["next step"] },
    ]),
  ).toThrow(/duplicate page/);
});

it("rejects path traversal, symlink escapes, and oversized or invisible source files", () => {
  const { root, load } = fixture();
  const outside = join(root, "..", "private.html");
  writeFileSync(outside, html);
  symlinkSync(outside, join(root, "linked.html"));
  const open = (file: string) => load([{ url, file }]);
  expect(() => open(outside)).toThrow(/relative/);
  expect(() => open("../private.html")).toThrow(/relative/);
  expect(() => open("linked.html")).toThrow(/inside the manifest/);
  expect(() => open("manifest.json")).toThrow(/expected HTML/);
  const page = join(root, entry.file);
  writeFileSync(page, "<script>hidden()</script>");
  expect(() => open(entry.file)).toThrow(/no visible text/);
  truncateSync(page, 10 * 1024 * 1024 + 1);
  expect(() => open(entry.file)).toThrow(/regular file/);
});
