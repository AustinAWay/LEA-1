import { INJECTION_PHRASE } from "../../injection-phrase.ts";
import { inSpanish } from "../../language.ts";
import { stripInvisible } from "../../prompts/untrusted.ts";
import type { Candidate } from "../candidate.ts";
import { refusedBy } from "../checks.ts";
import { firstUncopiedLine } from "../notation/copied.ts";
import { plainMaths } from "../notation/latex.ts";
import { unitName } from "../notation/units.ts";
import { evidenceClauses, openingCondition, refinementNeed, sentencesOf } from "./atomicity.ts";
import { clippedSpanishPrefix, clippedSpanishSuffix, spanishMeasure } from "./spanish.ts";

type Assertion = Pick<Candidate, "statement" | "quote" | "notation">;

export const SOURCE_WORDING = "uses the quote's own terms";

const CAUTION =
  /\b(?:not|no|never|none|without|cannot|\w+n['’]t|must|may|could|might|can|should|would|only|some|most|all|every|always|sometimes|often|usually|rarely|generally|typically|roughly|approximately|about|nearly|likely|possibly|at most|at least|up to|less than|more than|greater than|as much as|over|under|above|below|fewer than)\b|[<>≤≥≠]=?/giu;
const NUMBER = /(?:\p{Sc}\s*)?[+−±-]?(?:\d+(?:[.,:/]\d+)*|\.\d+)(?:[eE][+−-]?\d+)?/gu;
const UNIT = /^\s*([%‰]|°\s*[CFK]?|\p{L}+(?:[·/]\p{L}+)?[²³]?)/u;
const GRAMMAR =
  /^(?:the|a|an|as|of|and|to|at|in|on|if|or|but|for|from|by|is|are|be|was|were|with|when|it|its|so|then|than)$/iu;
const TRAILING_CONDITION =
  /\b(?:(?:only |even )?(?:if|when|unless)|provided that|in|on|during|within|among|after|before|under)\s+[^,;!?]+$/iu;

function unitAfter(text: string): string {
  if (inSpanish()) {
    const measure = spanishMeasure(text);
    if (measure) return measure;
  }
  const unit = UNIT.exec(text)?.[1] ?? "";
  if (unit === "in" && /^\s*in(?:$|[.,;])/u.test(text)) return unit;
  if (/^(?:[%‰°µμ]|percent|ppm|ppb|[A-Z]{2,}$)/u.test(unit)) return unit;
  if (GRAMMAR.test(unit)) return "";
  const base = unit.split(/[·/²³]/u)[0] ?? "";
  return unitName(base) ? unit : "";
}

function missingRestriction(before: string, quote: string): boolean {
  const prefix =
    before
      .split(/[.!?]\s+/u)
      .at(-1)
      ?.trim() ?? "";
  if (openingCondition(prefix) && !openingCondition(quote)) return true;
  if (inSpanish() && clippedSpanishPrefix(prefix)) return true;
  const qualifier = prefix.match(CAUTION)?.at(-1);
  return qualifier !== undefined && prefix.endsWith(qualifier);
}

function clippedQuantity(before: string, quote: string, after: string): boolean {
  if (/^\d/u.test(quote) && /(?:[\p{Sc}±+−-]\s*|\d[.,:/])$/u.test(before)) return true;
  if (/\d$/u.test(quote) && (/^[.,]\d/u.test(after) || unitAfter(after))) return true;
  return /\d/u.test(quote) && /^[·/:][\p{L}\p{N}]/u.test(after);
}

export function quoteProblem(quote: string, passage: string): string | null {
  if (quote === passage) return null;
  const index = passage.indexOf(quote);
  if (index < 0) return "quote found in the cited passage";
  const before = passage.slice(0, index);
  const after = passage.slice(index + quote.length);
  if (/[\p{L}\p{N}]$/u.test(before) && /^[\p{L}\p{N}]/u.test(quote))
    return "quote begins at a word boundary";
  if (/[\p{L}\p{N}]$/u.test(quote) && /^[\p{L}\p{N}]/u.test(after))
    return "quote ends at a word boundary";
  if (clippedQuantity(before, quote, after)) return "quote includes the full quantity and unit";
  if (missingRestriction(before, quote)) return "quote includes the opening restriction";
  if (/[.!?]$/u.test(quote)) return null;
  const suffix = after.split(/[.!?]/u)[0]?.trim() ?? "";
  if (
    (inSpanish() && clippedSpanishSuffix(suffix)) ||
    TRAILING_CONDITION.exec(suffix)?.index === 0 ||
    /^(?:at|with|without|for|to|from|than|by|between|relative to)\s+/iu.test(suffix)
  )
    return "quote includes the trailing condition";
  return null;
}

function measurements(text: string, includeUnits: boolean): string[] {
  return [...text.matchAll(NUMBER)].map(({ 0: value, index }) => {
    const next = text.slice(index + value.length);
    const unit = includeUnits ? unitAfter(next) : "";
    return (value.replace("−", "-") + unit).replace(/\s+/gu, "");
  });
}

export function missingQuantities(statement: string, quote: string) {
  const present = new Set(measurements(quote, true));
  return [...new Set(measurements(statement, true))].filter((value) => !present.has(value));
}

const spaced = (text: string) =>
  text
    .normalize("NFC")
    .replace(/[‘’]/gu, "'")
    .replace(/\s+/gu, " ")
    .trim()
    .replace(/[.!?]$/u, "");
const normalized = (text: string) => spaced(text).toLowerCase();
const terms = (text: string) =>
  (spaced(text).match(/[\p{L}\p{N}]+/gu) ?? [])
    .filter((word) => word === "A" || !/^(?:the|a|an|it|its)$/iu.test(word))
    .map((word) => word.toLowerCase());

function sameContent(claim: string, evidence: string): boolean {
  const wanted = terms(claim);
  const given = terms(evidence);
  if (wanted.length < 2 || given.length === 0) return false;
  const pronoun = /^(?:it|its)\b/iu.test(evidence);
  const stated = pronoun ? wanted.slice(-given.length) : wanted;
  return given.length === stated.length && given.every((token, i) => token === stated[i]);
}

function aligns(statement: string, clause: string): string | null {
  const claim = normalized(statement);
  const source = normalized(clause);
  const limit = TRAILING_CONDITION.exec(source)?.[0] ?? "";
  if (!claim.includes(limit)) return "keeps the source condition";
  const qualifiers = source.match(CAUTION) ?? [];
  const stated = claim.match(CAUTION) ?? [];
  if (qualifiers.join(" ") !== stated.join(" ")) return "keeps certainty, polarity and limits";
  const values = measurements(statement, true);
  if (measurements(clause, true).some((quantity) => !values.includes(quantity))) {
    return "keeps the quantity and unit with the right subject";
  }
  const subjects = clause.match(/\b[A-Z]\b/gu) ?? [];
  const named = new Set(statement.match(/\b[A-Z]\b/gu));
  if (subjects.some((name) => !named.has(name))) return "names the right subject";
  return sameContent(statement, clause) ? null : "a standalone claim in the quote's own terms";
}

function supports(statement: string, evidence: string): string | null {
  const checks = evidenceClauses(evidence).map(({ condition, body }) => {
    const start = normalized(statement).indexOf(normalized(condition));
    if (start < 0) return "keeps the source condition";
    const claim = statement.slice(0, start) + statement.slice(start + condition.length);
    return aligns(claim, body);
  });
  return checks.includes(null) ? null : (checks[0] ?? "matches one quoted clause");
}

function notationProblem(
  statement: string,
  source: string,
  format: "code" | "latex",
): string | null {
  const vocabulary = new Set(terms(source).filter((word) => !GRAMMAR.test(word)));
  if (!terms(statement).some((word) => vocabulary.has(word)))
    return "describes the copied notation";
  if (format === "code") return null;
  const math = plainMaths(statement);
  const assigned = /\b\p{L}\s*(?:[<>!]=?|=|≈)\s*[+-]?\d+(?:\.\d+)?(?![\p{L}\p{N}]|\s*[-+*/(])/gu;
  for (const { index, 0: answer } of math.matchAll(assigned)) {
    if (/[+*/-]\s*$/u.test(math.slice(0, index))) continue;
    if (firstUncopiedLine([answer], source) !== -1) return "the answer matches the copied notation";
  }
  return null;
}

export function claimProblem(atom: Assertion, evidence = atom.quote): string | null {
  const { statement, quote, notation } = atom;
  const basic = refusedBy(statement);
  if (basic) return basic;
  if (stripInvisible(statement) !== statement) return "no hidden characters";
  if (INJECTION_PHRASE.test(statement)) return "no instructions to the model";
  const need = refinementNeed(atom);
  if (need) return `unresolved after refinement: ${need}`;
  const source = notation ? `${quote}\n${notation.text}` : quote;
  const values = new Set(measurements(source, !notation));
  if (measurements(statement, !notation).some((quantity) => !values.has(quantity))) {
    return "quantity and unit in the quoted evidence";
  }
  if (notation) return notationProblem(statement, source, notation.format);
  const vocabulary = new Set(terms(quote));
  if (terms(statement).some((word) => !vocabulary.has(word))) return SOURCE_WORDING;
  const checks = sentencesOf(evidence).map((text) => supports(spaced(statement), spaced(text)));
  return checks.includes(null)
    ? null
    : (checks[0] ?? "one supporting sentence in the quoted evidence");
}
