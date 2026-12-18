import { cleanToken } from "../course/example-tokens.ts";
import { inSpanish } from "../language.ts";
import { gateResult } from "./gate-result.ts";
import { pictureInstruction } from "./picture-verb.ts";
import { spokenTextOnly } from "./text.ts";
import type { GateResult } from "./types.ts";

const ordinary = new Set(["ap", "i", "earths", "earth"]);
const initials = /^(?:[A-Z]\.){2,}(?:['’]?s?)$/;
const parts = (label: string) => label.toLowerCase().match(/[a-z\d]+/g) ?? [];

function nameIndex(names: readonly string[]) {
  const units = names.map(parts);
  const individual = new Set(units.flat());
  const sequences = units.map((words) => ` ${words.join(" ")} `);
  return (label: string) => {
    if (ordinary.has(label) || individual.has(label)) return true;
    const words = parts(label);
    if (words.length < 2) return false;
    const search = ` ${words.join(" ")} `;
    return sequences.some((entry) => entry.includes(search));
  };
}

function capitalized(body: string, allowed: readonly string[], known: ReadonlySet<string>) {
  const permitted = nameIndex(allowed);
  const flags = new Set<string>();
  let startsSentence = true;
  for (const token of body.match(/\S+/g) ?? []) {
    const first = startsSentence;
    const abbreviation = initials.test(token);
    startsSentence = !abbreviation && /[.?!]['"’”)]*$/.test(token);
    const word = cleanToken(token);
    const key = word.toLowerCase();
    if (!word || permitted(key)) continue;
    if (abbreviation) flags.add(token.replace(/['’]s$/, ""));
    else if (/^[A-Z][A-Z]+$/.test(word)) flags.add(word);
    else if (!first && /^[A-Z][a-z]/.test(word)) flags.add(word);
    else if (first && known.has(key) && /^[A-Z][a-z]+$/.test(word)) flags.add(word);
  }
  return Array.from(flags);
}

function caseOpeners(body: string): string[] {
  const cues = [
    /\bfor (?:instance|example)\b/i,
    /\bsuch as\b/i,
    /\bthink of\b/i,
    /\bimagine\b/i,
    /\btake (?:an?|the)\b/i,
  ];
  if (inSpanish()) {
    cues.push(
      /\b(?:a modo de ejemplo|imagínate|imagina|piensa en|pongamos por caso|por ejemplo|supongamos que|tal(?:es)? como)\b/iu,
    );
  }
  const hits = cues.flatMap((pattern) => body.match(pattern)?.slice(0, 1) ?? []);
  const illustration = pictureInstruction(body);
  if (illustration) hits.push(illustration);
  return hits.map((cue) => `Example cue “${cue}”`);
}

export function checkOverviewCases(
  script: string,
  declaredCases: readonly string[],
  allowedNames: readonly string[],
  caseKeywords: ReadonlySet<string>,
): GateResult {
  const narration = spokenTextOnly(script);
  const evidence = caseOpeners(narration);
  const labels = declaredCases.flatMap((label) => label.trim() || []);
  const names = capitalized(narration, allowedNames, caseKeywords);
  if (labels.length) evidence.unshift(`Examples in metadata: ${labels.join(", ")}`);
  if (names.length) evidence.push(`Unassigned names: ${names.join(", ")}`);
  const ok = !evidence.length;
  return gateResult(
    "overviewAbstraction",
    ok,
    ok
      ? "The overview stays general."
      : "Reserve named cases and illustrations for the individual topics.",
    evidence,
  );
}
