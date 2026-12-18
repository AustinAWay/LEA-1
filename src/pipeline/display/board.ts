import katex from "katex";
import type { BundledLanguage, createHighlighter } from "shiki";
import type { Notation } from "../atoms/notation/notation.ts";
import type { KitExhibit } from "../course/types.ts";
import { inSpanish } from "../language.ts";
import { escapeMarkup } from "./escape-markup.ts";
import { digitsToWords } from "./math-rules.ts";
import { spokenMath } from "./math-speech.ts";
import { toSpoken } from "./normalize.ts";

const THEME = "github-light";
const ALIGNED = /^\s*\\begin\{(?:aligned|align\*?)\}([\s\S]*)\\end\{(?:aligned|align\*?)\}\s*$/u;
const LINE_BREAK = /\\\\/u;

export interface DrawnExhibit {
  readonly id: string;
  readonly kind: KitExhibit["kind"];
  readonly html: string;
  readonly alt: string;
}

export function exhibitFromNotation(
  id: string,
  notation: { format: Notation["format"]; text: string; language: string | null },
): KitExhibit {
  if (notation.format === "code") {
    return {
      id,
      kind: "code",
      notation: notation.text,
      language: notation.language,
      steps: [],
      alt: "",
    };
  }
  const steps = latexSteps(notation.text);
  return {
    id,
    kind: steps.length > 1 ? "worked" : "formula",
    notation: notation.text,
    language: null,
    steps: steps.length > 1 ? steps : [],
    alt: "",
  };
}

export function latexSteps(latex: string): string[] {
  const body = ALIGNED.exec(latex)?.[1] ?? latex;
  return body
    .split(LINE_BREAK)
    .map((line) => line.replaceAll("&", "").trim())
    .filter((line) => line.length > 0);
}

function drawLatex(latex: string): string {
  return katex.renderToString(latex, { displayMode: true, throwOnError: true });
}

let highlighter: ReturnType<typeof createHighlighter> | null = null;

async function drawCode(source: string, language: string | null): Promise<string> {
  highlighter ??= import("shiki")
    .then(({ createHighlighter }) => createHighlighter({ themes: [THEME], langs: [] }))
    .catch((error: unknown) => {
      highlighter = null;
      throw error;
    });
  const ready = await highlighter;
  const isBundled = (name: string): name is BundledLanguage =>
    Object.hasOwn(ready.getBundledLanguages(), name);
  const lang = language !== null && isBundled(language) ? language : "text";
  if (lang !== "text" && !ready.getLoadedLanguages().includes(lang)) await ready.loadLanguage(lang);
  return ready.codeToHtml(source, { lang, theme: THEME });
}

function codeAlt(exhibit: KitExhibit): string {
  const lines = exhibit.notation.split("\n").length;
  if (inSpanish())
    return (
      "Código en " +
      (exhibit.language ?? "texto plano") +
      ", " +
      lines +
      (lines === 1 ? " línea" : " líneas")
    );
  const language = exhibit.language ?? "plain text";
  return `${language} code, ${lines} ${lines === 1 ? "line" : "lines"}`;
}

const CELL_SEPARATOR = " | ";

function tableRows(notation: string): string[][] {
  return notation
    .split("\n")
    .map((line) => line.trim())
    .filter((line) => line.length > 0)
    .map((line) => line.split(CELL_SEPARATOR).map((cell) => cell.trim()));
}

function drawTable(notation: string): string {
  const [head = [], ...body] = tableRows(notation);
  const row = (cells: string[], tag: string) =>
    `<tr>${cells.map((cell) => `<${tag}>${escapeMarkup(cell, "html")}</${tag}>`).join("")}</tr>`;
  return `<table><thead>${row(head, "th")}</thead><tbody>${body.map((cells) => row(cells, "td")).join("")}</tbody></table>`;
}

function tableAlt(notation: string): string {
  const [head = [], ...body] = tableRows(notation);
  if (inSpanish()) {
    const descriptions = body.map(
      (cells, index) =>
        "Fila " +
        (index + 1) +
        ". " +
        cells.map((cell, i) => `${head[i] ?? `columna ${i + 1}`} vale ${cell}`).join(", "),
    );
    return toSpoken([`Tabla con columnas ${head.join(", ")}`, ...descriptions].join(". ")).spoken;
  }
  const rows = body.map(
    (cells, index) =>
      `Row ${index + 1}: ${cells.map((cell, column) => `${head[column] ?? `column ${column + 1}`} is ${cell}`).join(", ")}`,
  );
  return digitsToWords([`Table with columns ${head.join(", ")}`, ...rows].join(". "));
}

async function describeMath(lines: string[]) {
  if (!inSpanish()) return lines.map(spokenMath).join(". ");
  const { spanishMath } = await import("./spanish-math.ts");
  return lines.map(spanishMath).join(". ");
}

export async function drawExhibit(exhibit: KitExhibit): Promise<DrawnExhibit> {
  if (exhibit.kind === "table") {
    return {
      id: exhibit.id,
      kind: exhibit.kind,
      html: drawTable(exhibit.notation),
      alt: tableAlt(exhibit.notation),
    };
  }
  if (exhibit.kind === "code") {
    return {
      id: exhibit.id,
      kind: exhibit.kind,
      html: await drawCode(exhibit.notation, exhibit.language),
      alt: codeAlt(exhibit),
    };
  }
  const lines = exhibit.kind === "worked" ? exhibit.steps : [exhibit.notation];
  return {
    id: exhibit.id,
    kind: exhibit.kind,
    html: lines.map(drawLatex).join("\n"),
    alt: await describeMath(lines),
  };
}
