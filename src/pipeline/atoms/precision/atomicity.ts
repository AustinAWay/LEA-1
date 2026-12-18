import { inSpanish } from "../../language.ts";
import type { Candidate } from "../candidate.ts";
import { sentenceCount } from "../checks.ts";
import { spanishClauses, spanishCondition, spanishRefinement } from "./spanish.ts";

const OPENING_CONDITION =
  /^(?:(?:only |even )?(?:if|when|unless)|between|after|before|during|within|without|with|under|for|in|on|at|among|above|below|over|provided that) [^,;!?]+(?=,)/iu;
const CONDITION = /\b(?:if|when|unless|provided that)\b/iu;
const REFERENCE = /^(?:it|they|he|she|its|their|these|those|this|that|such)\b/iu;
const VAGUE =
  /\b(?:plays? (?:an? )?(?:\w+ )?role|(?:is|are|was|were) (?:very )?(?:important|useful|significant|essential)|has (?:several|various|many) (?:effects|uses|benefits)|affects?|influences?|impacts?)\b/iu;
const FINITE =
  /^(?:is|are|was|were|has|have|had|can|may|might|must|should|does|do|did|will|would|could|became|rose|fell|grew|took|went)$/iu;
const MODAL = /^(?:can|may|might|must|should|will|would|could)$/iu;
const INFLECTED = /^(?!.*(?:ous|ness|sis|ss)$)\p{L}{2,}(?:ed|s)$/iu;
const JOINT =
  /\b(?:between|ratio of|sum of|product of|combination of|pair of|mix(?:es|ture of)?|both|neither|either)\b/iu;
const LINK =
  /[,;；]\s*then\b|,(?=\s+\p{L})|[;；]|\b(?:whereas|but|and then|as well as|and|while|yet)\b/giu;
const words = (s: string) => s.match(/[\p{L}\p{N}]+/gu) ?? [];
const verb = (word: string) => INFLECTED.test(word) || FINITE.test(word);
const SENTENCES = new Intl.Segmenter("en", { granularity: "sentence" });
const SHORT_BREAK = /\b\p{Ll}{2,3}[.!?]\s+\p{Lu}/u;

export function sentencesOf(text: string): string[] {
  if (sentenceCount(text) === 1 && !SHORT_BREAK.test(text)) return [text];
  return [...SENTENCES.segment(text)].map(({ segment }) => segment.trim());
}

export function openingCondition(text: string): string {
  return OPENING_CONDITION.exec(text)?.[0] ?? (inSpanish() ? spanishCondition(text) : "");
}

function hasPredicate(after: readonly string[]): boolean {
  const [first = "", second = ""] = after;
  if (verb(first) || after.some((word) => FINITE.test(word))) return true;
  if (/(?:ous|ive|al)$/iu.test(first)) return false;
  return second !== "" && (/ly$/iu.test(first) || verb(second));
}

function jointObjects(left: string, right: string): boolean {
  if (left.endsWith(")") && right.startsWith("(")) return true;
  if (/\b[A-Z]+$/u.test(left) && /^[A-Z]+\b/u.test(right)) return true;
  if (/\b\p{Lu}\p{Ll}+$/u.test(left) && /^(?:the )?\p{Lu}\p{Ll}+/u.test(right)) return true;
  if (/\d/u.test(left) && /^\d+(?:[.,]\d+)?\s*\S+(?: respectively)?[.!?]?$/iu.test(right))
    return true;
  return false;
}

function pairedNouns(before: readonly string[], after: readonly string[]): boolean {
  if (!before.slice(1, -1).some(verb)) return false;
  const [first = "", second = ""] = after;
  if (/s$/iu.test(before.at(-1) ?? "") && /s$/iu.test(first))
    return !second || /^(?:in|of|from|on|at|for|with)$/iu.test(second);
  return after.length === 2 && !verb(first) && /s$/iu.test(second) && !FINITE.test(second);
}

function separatePredicates(left: string, right: string): boolean {
  const previous = left.split(/\band\b/iu).at(-1) ?? "";
  if (JOINT.test(previous) || (CONDITION.test(left) && !CONDITION.test(right))) return false;
  if (jointObjects(left, right.trim())) return false;
  const before = words(left.replace(/^(?:the|an) /iu, ""));
  const after = words(right.trim().replace(/^(?:the|an) /iu, ""));
  if (before.length < 2 || after.length === 0) return false;
  if (/\d/u.test(left) && /\d/u.test(right)) return true;
  if (after.length === 1 && /\b(?:is|are|was|were) \p{L}+$/iu.test(left)) return true;
  if (pairedNouns(before, after)) return false;
  if (before.slice(1).some(verb)) return hasPredicate(after);
  return INFLECTED.test(before[0] ?? "") && after.length > 1;
}

function commaSplice(left: string, right: string): boolean {
  const [subject = "", predicate = ""] = words(right.trim().replace(/^the /iu, ""));
  if (/^(?:and|or|but|while|which|who|that|whereas|when|if)$/iu.test(subject)) return false;
  return FINITE.test(predicate) && words(left).slice(1).some(verb);
}

function clauses(body: string): string[] {
  const parts: string[] = [];
  let start = 0;
  for (const { 0: link, index } of body.matchAll(LINK)) {
    const end = index + link.length;
    const before = body.slice(start, index).trim().replace(/,$/u, "");
    if (link === "," && !commaSplice(before, body.slice(end))) continue;
    if (/^but$/iu.test(link) && /^\s+(?:not|no (?:more|less) than)\b/iu.test(body.slice(end)))
      continue;
    if (/^(?:and|while|yet)$/iu.test(link) && !separatePredicates(before, body.slice(end)))
      continue;
    parts.push(before);
    start = end;
  }
  parts.push(body.slice(start).trim());
  return parts;
}

function withSharedSubject(first: string, next: string): string {
  const head = words(first);
  const tail = words(next);
  if (/^\d/u.test(next)) {
    const amount = /\d+(?:[.,]\d+)?[^\d]*$/u.exec(first);
    if (amount) return first.slice(0, amount.index) + next;
  }
  const auxiliary = head.findIndex((word) => FINITE.test(word));
  const predicate = auxiliary < 0 ? head.findIndex((word, i) => i > 0 && verb(word)) : auxiliary;
  if (predicate < 1 || (!verb(tail[0] ?? "") && tail.slice(1).some(verb))) return next;
  const inheritModal = MODAL.test(head[predicate] ?? "") && !FINITE.test(tail[0] ?? "");
  const nominal = FINITE.test(head[predicate] ?? "") && !verb(tail[0] ?? "");
  const prefix = head.slice(0, predicate + Number(inheritModal || nominal));
  return `${prefix.join(" ")} ${next}`;
}

export function evidenceClauses(text: string) {
  const shared = openingCondition(text);
  const body = text.slice(shared.length).replace(/^,\s*/u, "");
  const split = inSpanish() ? spanishClauses(body) : null;
  if (split) return split.map((part) => ({ condition: shared, body: part }));
  const pair = /^(.+?) both (\p{L}+) and (\p{L}+)(\s+.+)?[.!?]?$/iu.exec(body);
  if (pair && MODAL.test(words(pair[1] ?? "").at(-1) ?? "")) {
    return [pair[2], pair[3]].map((action) => ({
      condition: shared,
      body: `${pair[1]} ${action}${pair[4] ?? ""}`,
    }));
  }
  const [first = "", ...rest] = clauses(body);
  const parts = [{ condition: shared, body: first }];
  const [subject = ""] = words(first);
  for (const part of rest) {
    const local = openingCondition(part);
    const condition = local || shared;
    const assertion = part.slice(local.length).replace(/^,\s*/u, "");
    parts.push({ condition, body: withSharedSubject(first, assertion) });
    if (INFLECTED.test(subject) && !hasPredicate(words(assertion))) {
      parts.push({ condition, body: `${subject} ${assertion}` });
      if (words(first).length === 2 && words(assertion).length > 1) {
        parts.push({ condition, body: first + assertion.slice(assertion.indexOf(" ")) });
      }
    }
  }
  return parts;
}

export type RefinementNeed = "separate claims" | "name the subject" | "make the claim specific";

export function refinementNeed(
  atom: Pick<Candidate, "statement" | "notation">,
): RefinementNeed | null {
  const statement = atom.statement.trim();
  const text =
    atom.notation?.format === "code" ? statement.replace(atom.notation.text, "") : statement;
  if (sentencesOf(text).length > 1) return "separate claims";
  const worked = atom.notation?.format === "latex" && atom.notation.text.includes("\\\\");
  const body = worked ? text.replace(/\band (?:then )?(?=\p{L}+ing\b)/giu, "") : text;
  if (evidenceClauses(body).length > 1) return "separate claims";
  const assertion = text.slice(openingCondition(text).length).replace(/^,\s*/u, "");
  if (REFERENCE.test(assertion)) return "name the subject";
  if (assertion.endsWith("?") || (VAGUE.test(assertion) && !/\d/u.test(assertion)))
    return "make the claim specific";
  return inSpanish() ? spanishRefinement(assertion) : null;
}
