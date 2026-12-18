import { escapeMarkup } from "../../display/escape-markup.ts";
import { inSpanish } from "../../language.ts";

const dejavuSansAsciiAdvances = [
  32, 41, 46, 84, 64, 96, 78, 28, 40, 40, 50, 84, 32, 37, 32, 34, 64, 64, 64, 64, 64, 64, 64, 64,
  64, 64, 34, 34, 84, 84, 84, 54, 100, 69, 69, 70, 78, 64, 58, 78, 76, 30, 30, 66, 56, 87, 75, 79,
  61, 79, 70, 64, 62, 74, 69, 99, 69, 62, 69, 40, 34, 40, 84, 50, 50, 62, 64, 55, 64, 62, 36, 64,
  64, 28, 28, 58, 28, 98, 64, 62, 64, 64, 42, 53, 40, 64, 60, 82, 60, 60, 53, 64, 34, 64, 84,
];
const dejavuSansBoldAsciiAdvances = [
  35, 46, 53, 84, 70, 101, 88, 31, 46, 46, 53, 84, 38, 42, 38, 37, 70, 70, 70, 70, 70, 70, 70, 70,
  70, 70, 40, 40, 84, 84, 84, 59, 100, 78, 77, 74, 84, 69, 69, 83, 84, 38, 38, 78, 64, 100, 84, 86,
  74, 86, 78, 73, 69, 82, 78, 111, 78, 73, 73, 46, 37, 46, 84, 50, 50, 68, 72, 60, 72, 68, 44, 72,
  72, 35, 35, 67, 35, 105, 72, 69, 72, 72, 50, 60, 48, 72, 66, 93, 65, 66, 59, 72, 37, 72, 84,
];

const graphemes = new Intl.Segmenter("en", { granularity: "grapheme" });
const leading = 1.22;

export function decimal(value: number, digits?: number) {
  const text = digits === undefined ? String(value) : value.toFixed(digits);
  return inSpanish() ? text.replace(".", ",") : text;
}

function measure(text: string, bold: boolean) {
  const table = bold ? dejavuSansBoldAsciiAdvances : dejavuSansAsciiAdvances;
  let width = 0;
  for (const letter of text) {
    if (/[\p{Mark}\p{Default_Ignorable_Code_Point}]/u.test(letter)) continue;
    const base = letter.normalize("NFD").charCodeAt(0);
    width +=
      table[base - 32] ?? (/\p{Symbol}/u.test(letter) ? 148 : /\p{Lu}/u.test(letter) ? 134 : 112);
  }
  return width / 100;
}

function wordsOf(value: string, bold: boolean, limit: number) {
  const space = measure(" ", bold);
  return value.split(" ").flatMap((word) => {
    const width = measure(word, bold);
    if (width <= limit) return [{ text: word, width, space }];
    return Array.from(graphemes.segment(word), ({ segment, index }) => ({
      text: segment,
      width: measure(segment, bold),
      space: index === 0 ? space : 0,
    }));
  });
}

type Words = ReturnType<typeof wordsOf>;

function wrap(words: Words, limit: number) {
  const lines: string[] = [];
  let line = "";
  let width = 0;
  for (const word of words) {
    if (line && width + word.space + word.width > limit) {
      lines.push(line);
      line = "";
      width = 0;
    }
    width += word.width + (line ? word.space : 0);
    line += line && word.space ? ` ${word.text}` : word.text;
  }
  lines.push(line);
  return lines;
}

function balance(words: Words, max: number, min: number, lines: string[]) {
  for (let i = 0; i < 6 && lines.length > 1; i++) {
    const width = (min + max) / 2;
    const candidate = wrap(words, width);
    if (candidate.length > lines.length) min = width;
    else {
      max = width;
      lines = candidate;
    }
  }
  return lines;
}

function printable(text: string) {
  return text.replace(/[\p{Cc}\p{Cs}\p{Bidi_Control}\ufffe\uffff]/gu, " ").trim();
}

export function fitLine(value: string, width: number, maxSize: number, bold = true) {
  const text = printable(value);
  const ems = measure(text, bold);
  const size = Math.min(maxSize, Math.floor((0.96 * width) / ems));
  return { lines: [text], size, bold, height: size * leading, width: ems * size };
}

export function fitText(
  value: string,
  width: number,
  height: number,
  maxSize: number,
  bold = true,
) {
  const single = fitLine(value, width, maxSize, bold);
  if (single.size >= maxSize * 0.82 && single.height <= height) return single;
  const available = width * 0.96;
  const words = wordsOf(printable(value), bold, available / Math.min(22, maxSize));
  const longest = Math.max(...words.map((word) => word.width));
  let size = Math.floor(Math.min(maxSize, available / longest, height / leading));
  let lines = wrap(words, available / size);
  while (size > 1 && lines.length * size * leading > height) {
    size--;
    lines = wrap(words, available / size);
  }
  lines = balance(words, available / size, longest, lines);
  return {
    lines,
    size,
    bold,
    height: lines.length * size * leading,
    width: Math.max(...lines.map((line) => measure(line, bold))) * size,
  };
}

export function writeText(
  text: ReturnType<typeof fitText>,
  x: number,
  y: number,
  color: string,
  anchor: "start" | "middle" | "end" = "middle",
  family: "DejaVu Sans" | "Noto Sans" = "DejaVu Sans",
) {
  const { lines, size, bold } = text;
  const first = y + size * (0.35 - ((lines.length - 1) * leading) / 2);
  const rows = lines.map(
    (line, i) =>
      `<text x="${x}" y="${first + i * size * leading}">${escapeMarkup(line, "xml")}</text>`,
  );
  return `<g xml:space="preserve" font-family="${family}, sans-serif" font-size="${size}" font-weight="${bold ? 700 : 400}" fill="${color}" text-anchor="${anchor}">${rows.join("")}</g>`;
}
