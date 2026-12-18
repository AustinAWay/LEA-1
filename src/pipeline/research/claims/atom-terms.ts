import { inSpanish } from "../../language.ts";
import type { AtomCitation, AtomClaim } from "./atom-types.ts";

const COMMON_WORDS = new Set(
  "a an the and are as at be by for from has have he her his in is it its of on or that their they this to was were which with".split(
    " ",
  ),
);

const BILINGUAL_COMMON_WORDS = new Set([
  ...COMMON_WORDS,
  ..."al como cómo con cual cuál de del donde dónde el ella ellas ellos en es esta estas este estos la las lo los o para por que qué se son su sus un una unas unos y".split(
    " ",
  ),
]);

export function queryTerms(text: string) {
  const common = inSpanish() ? BILINGUAL_COMMON_WORDS : COMMON_WORDS;
  const words =
    text
      .normalize("NFKC")
      .toLowerCase()
      .match(/[\p{L}\p{N}]+(?:[.'’-][\p{L}\p{N}]+)*(?:\+\+|#)?/gu) ?? [];
  return [...new Set(words.filter((word) => !common.has(word)))];
}

export function terms(text: string) {
  return queryTerms(inSpanish() ? text.normalize("NFD").replace(/[\u0301\u0308]/gu, "") : text);
}

export function evidenceTerms({ claim, primary }: { claim: AtomClaim; primary: AtomCitation }) {
  return terms(
    inSpanish() ? [claim.topic, claim.statement, primary.quote].join(" ") : claim.statement,
  );
}
