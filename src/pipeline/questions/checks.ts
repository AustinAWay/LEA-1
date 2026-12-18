import { classifyWebAddresses } from "../gates/web-addresses.ts";
import { inSpanish } from "../language.ts";
import { stripInvisible } from "../prompts/untrusted.ts";
import { spanishProse } from "../reading/spanish.ts";
import type { ChoiceDraft, QuestionDraft, QuestionTopic } from "./types.ts";

const GIVEAWAY_PHRASES = /\b(?:both (?:[ab]|of the)|(?:none of|all(?: of)?) the above)\b/iu;
const SPANISH_GIVEAWAYS =
  /\b(?:(?:tod[oa]s|ningun[oa]) (?:de )?(?:l[oa]s )?anteriores|ambas (?:opciones|respuestas)|(?:las )?opciones [a-d] y [a-d])\b/iu;
const MIN_ECHO_CHARS = 15;
const LONG_ANSWER_MARGIN = 25;
const LONG_ANSWER_RATIO = 1.5;
const SPREAD_RATIO = 3;

const squash = (text: string) =>
  text
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim();

function textsOf(draft: QuestionDraft): string[] {
  if (draft.type === "choice") {
    return [
      draft.stem,
      draft.explanation,
      ...draft.options.flatMap((option) => [option.text, option.whyWrong ?? ""]),
    ];
  }
  if (draft.type === "written") return [draft.stem, draft.explanation, draft.modelAnswer];
  if (draft.type === "code") {
    const { starter, solution, checks } = draft.codeKey;
    return [
      draft.stem,
      draft.explanation,
      ...[starter, solution].flatMap((files) => [
        files.html ?? "",
        files.css ?? "",
        files.js ?? "",
      ]),
      JSON.stringify(checks),
    ];
  }
  return [draft.stem, draft.explanation, draft.numberKey.template];
}

function addressProblem(draft: QuestionDraft): { problem: string | null; possible: string[] } {
  const texts = textsOf(draft);
  if (texts.some((text) => stripInvisible(text) !== text)) {
    return { problem: "it holds an invisible character", possible: [] };
  }
  const found = texts.map((text) => classifyWebAddresses(text));
  const addresses = found.flatMap((hit) => hit.addresses);
  if (addresses.length > 0)
    return { problem: `it holds a web address: ${addresses[0]}`, possible: [] };
  return { problem: null, possible: found.flatMap((hit) => hit.ambiguous) };
}

function choiceProblem(draft: ChoiceDraft): string | null {
  const { options, key, stem } = draft;
  if (options.length < 2 || options.length > 4) return "a choice question has 2 to 4 options";
  if (options.filter((option) => option.id === key).length !== 1)
    return "it must have exactly one key";
  const texts = options.map((option) => squash(option.text));
  if (texts.some((text) => text === "")) return "an option is empty";
  if (new Set(texts).size !== texts.length) return "two options say the same thing";
  if (
    options.some(
      (option) =>
        GIVEAWAY_PHRASES.test(option.text) || (inSpanish() && SPANISH_GIVEAWAYS.test(option.text)),
    )
  ) {
    return "it uses an 'all of the above' style option";
  }
  const correct = options.find((option) => option.id === key);
  const echo = squash(correct?.text ?? "");
  if (echo.length >= MIN_ECHO_CHARS && squash(stem).includes(echo)) {
    return "the correct answer's wording sits in the stem";
  }
  const lengths = options.map((option) => option.text.length);
  const longest = Math.max(...lengths);
  const shortest = Math.min(...lengths);
  const others = options.filter((option) => option.id !== key).map((option) => option.text.length);
  const correctLength = correct?.text.length ?? 0;
  if (
    correctLength > Math.max(...others) * LONG_ANSWER_RATIO &&
    correctLength - Math.max(...others) > LONG_ANSWER_MARGIN
  ) {
    return "the keyed answer stands out because it is longer than the others";
  }
  if (longest > shortest * SPREAD_RATIO && longest - shortest > LONG_ANSWER_MARGIN) {
    return "the options differ too much in length";
  }
  return options.some((option) => option.id !== key && option.whyWrong === null)
    ? "a wrong option has no reason"
    : null;
}

function shapeProblem(draft: QuestionDraft, topic: QuestionTopic): string | null {
  if (draft.stem.trim() === "" || draft.explanation.trim() === "") {
    return "the stem or the explanation is empty";
  }
  const known = new Set(topic.atoms.map((atom) => atom.id));
  if (draft.plan.atomIds.some((id) => !known.has(id)))
    return "it tests an atom that does not exist";
  if (draft.type === "choice") return choiceProblem(draft);
  if (draft.type === "written") {
    if (draft.rubric.length === 0) return "a written question needs a rubric";
    return squash(draft.modelAnswer) === squash(draft.stem)
      ? "the model answer repeats the prompt"
      : null;
  }
  if (draft.type === "code") {
    return draft.codeKey.checks.length === 0 ? "a code task needs at least one check" : null;
  }
  return draft.numberKey.variants.length === 0 ? "a number question needs a variant" : null;
}

export interface Checked {
  readonly problem: string | null;
  readonly possibleAddresses: readonly string[];
}

export function checkDraft(draft: QuestionDraft, topic: QuestionTopic): Checked {
  const address = addressProblem(draft);
  const prose = draft.type === "code" ? [draft.stem, draft.explanation] : textsOf(draft);
  const problem =
    address.problem ??
    shapeProblem(draft, topic) ??
    (inSpanish() ? (prose.map(spanishProse).find(Boolean) ?? null) : null);
  return { problem, possibleAddresses: address.possible };
}
