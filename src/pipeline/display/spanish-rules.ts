import { toCardinal, toCurrency, toOrdinal } from "n2words/es";
import { romanValue } from "./numbers.ts";
import { NoSpokenForm, rule, type SpeechRule } from "./rule.ts";

const GROUPED = String.raw`\d{1,3}(?:(?:\.\d{3})+(?:,\d+|\.\d{3})|(?:,\d{3})+(?:\.\d+|,\d{3}))`;
const INTEGER = String.raw`(?:\d{1,3}(?:[ \u00a0\u202f]\d{3})+(?!\d)|\d+)`;
const NUMBER = String.raw`(?:${GROUPED}|${INTEGER}(?:[.,]\d+)?)`;
const UNITS: ReadonlyMap<string, readonly [string, string]> = new Map([
  ["km/h", ["kilómetro por hora", "kilómetros por hora"]],
  ["m²", ["metro cuadrado", "metros cuadrados"]],
  ["m³", ["metro cúbico", "metros cúbicos"]],
  ["km", ["kilómetro", "kilómetros"]],
  ["cm", ["centímetro", "centímetros"]],
  ["mm", ["milímetro", "milímetros"]],
  ["kg", ["kilogramo", "kilogramos"]],
  ["mg", ["miligramo", "miligramos"]],
  ["mi", ["milla", "millas"]],
  ["ft", ["pie", "pies"]],
  ["px", ["píxel", "píxeles"]],
  ["ms", ["milisegundo", "milisegundos"]],
  ["KB", ["kilobyte", "kilobytes"]],
  ["MB", ["megabyte", "megabytes"]],
  ["GB", ["gigabyte", "gigabytes"]],
  ["mL", ["mililitro", "mililitros"]],
  ["°C", ["grado Celsius", "grados Celsius"]],
  ["°F", ["grado Fahrenheit", "grados Fahrenheit"]],
]);

const SYMBOLS: ReadonlyMap<string, string> = new Map([
  ["+", "más"],
  ["=", "igual a"],
  ["<", "es menor que"],
  [">", "es mayor que"],
  ["≤", "es menor o igual que"],
  ["≥", "es mayor o igual que"],
  ["≠", "no es igual a"],
  ["≈", "es aproximadamente"],
  ["±", "más o menos"],
  ["×", "por"],
  ["÷", "dividido entre"],
  ["π", "pi"],
  ["→", "da"],
  ["&", "y"],
  ["°", "grados"],
  ["−", "menos"],
]);

function ungroup(text: string): string {
  const marks = text.match(/[.,]/g);
  return marks && marks.length > 1 ? text.replaceAll(marks[0] ?? "", "") : text.replace(/\s/g, "");
}

function number(raw: string): string {
  const text = ungroup(raw);
  const [whole = "", digits] = text.split(/[.,]/);
  if (!digits) return toCardinal(whole);
  const separator = text.includes(",") ? "coma" : "punto";
  return `${toCardinal(whole)} ${separator} ${[...digits].map((d) => toCardinal(d)).join(" ")}`;
}

function beforeNoun(text: string, feminine = false): string {
  const value = ungroup(text);
  if (/[.,]/.test(value)) return number(value);
  if (feminine) return toCardinal(value, { gender: "feminine" });
  return toCardinal(value)
    .replace(/veintiuno$/, "veintiún")
    .replace(/uno$/, "un");
}

function measure(amount: string, unit: string): string {
  const names = UNITS.get(unit);
  if (!names) throw new NoSpokenForm(`unidad ${unit}`);
  const value = Number(ungroup(amount).replace(",", "."));
  const count = beforeNoun(amount, unit === "mi");
  return `${count} ${value === 1 ? names[0] : names[1]}`;
}

function fraction(top: string, bottom: string): string {
  const denominator = Number(bottom);
  if (denominator < 2 || denominator > 10) return `${number(top)} sobre ${number(bottom)}`;
  const part = denominator === 2 ? "medio" : denominator === 3 ? "tercio" : toOrdinal(bottom);
  return `${beforeNoun(top)} ${part}${Number(top) === 1 ? "" : "s"}`;
}

function elements(formula: string): string {
  return [...formula.normalize("NFKC").matchAll(/[A-Z][a-z]?|\d+/g)]
    .map(([part]) => (/\d/.test(part) ? number(part) : part))
    .join(" ");
}

export const SPANISH_RULES: readonly SpeechRule[] = [
  rule("punctuation", "[¡¿«»]", (m) => m[0]),
  rule("accent", String.raw`\p{L}\p{M}+`, (m) => m[0].normalize()),
  rule(
    "chemical",
    String.raw`(?<!\p{L})(?=[A-Z][A-Za-z]*[₀-₉])(?:[A-Z][a-z]?[₀-₉]*)+(?!\p{L})`,
    (m) => elements(m[0]),
  ),
  rule("century", String.raw`(?<=\b[sS]iglo )[IVXLCDM]+(?![\p{L}\d])`, (m) => {
    const century = romanValue(m[0]);
    if (!century) throw new NoSpokenForm("siglo");
    return toCardinal(century);
  }),
  rule("fraction", String.raw`(?<![\d/])(\d+)/(\d+)(?![\d/])`, (m) =>
    fraction(m[1] ?? "", m[2] ?? ""),
  ),
  rule("money", String.raw`[$€]\s?${NUMBER}|${NUMBER}\s?[$€]`, (m) => {
    const amount = ungroup(m[0].replace(/[$€]/, "").trim()).replace(",", ".");
    return toCurrency(amount, { currency: m[0].includes("€") ? "EUR" : "USD" });
  }),
  rule("time", String.raw`(?<!\d)([01]?\d|2[0-3]):([0-5]\d)(?!\d)`, (m) => {
    const hours = toCardinal(m[1] ?? "", { gender: "feminine" });
    const minutes = m[2] ?? "";
    return `${hours} ${minutes === "00" ? "en punto" : toCardinal(minutes)}`;
  }),
  rule(
    "duration",
    String.raw`\d+(?= (?:años?|mes(?:es)?|días?|minutos?|segundos?)(?!\p{L}))`,
    (m) => beforeNoun(m[0]),
  ),
  rule("duration-feminine", String.raw`\d+(?= (?:horas?|semanas?)(?!\p{L}))`, (m) =>
    beforeNoun(m[0], true),
  ),
  rule("measure", String.raw`(${NUMBER})\s?(${[...UNITS.keys()].join("|")})(?![\p{L}\d])`, (m) =>
    measure(m[1] ?? "", m[2] ?? ""),
  ),
  rule("percent", String.raw`(${NUMBER})\s?%`, (m) => `${number(m[1] ?? "")} por ciento`),
  rule("power", String.raw`([a-zA-Z])(?:\^(\d+)|([⁰¹²³⁴⁵⁶⁷⁸⁹]+))`, (m) => {
    const exponent = m[2] ?? (m[3] ?? "").normalize("NFKC");
    if (exponent === "2") return `${m[1]} al cuadrado`;
    if (exponent === "3") return `${m[1]} al cubo`;
    return `${m[1]} elevado a ${number(exponent)}`;
  }),
  rule("percent-range", String.raw`(?<=\d)-(?=${NUMBER}\s?%)`, () => "a"),
  rule("minus", String.raw`-(?=\d)|(?<= )-(?= )`, () => "menos"),
  rule("range", String.raw`(?<=\d)–(?=\d)`, () => "a"),
  rule("number", NUMBER, (m) => number(m[0])),
  rule("symbol", `[${[...SYMBOLS.keys()].join("")}]`, (m) => SYMBOLS.get(m[0]) ?? m[0]),
];
