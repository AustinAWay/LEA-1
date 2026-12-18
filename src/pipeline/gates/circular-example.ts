import { labelAlternatives, norm } from "../course/term-variants.ts";
import { inSpanish } from "../language.ts";
import { gateResult } from "./gate-result.ts";
import { splitOnTerminators } from "./text.ts";

function grammar(verbs: string, modifiers: string, references: string, determiners: string) {
  const words = (s: string) => new Set(s.split(" "));
  return {
    links: words(verbs),
    skip: words(modifiers),
    thirdPerson: words(references),
    articles: words(determiners),
  };
}

const english = grammar(
  "are is",
  "a also an another form just kind of one really simply sort still the type",
  "it that there these this those which who",
  "a an that the these this those",
);
const spanish = grammar(
  "es son",
  "clase de el forma la las los otra otro tipo un una unas unos",
  "aquello esa esas ese eso esos esta estas este esto estos",
  "el esa ese esta este la las los un una",
);
type Grammar = typeof english;
type Result = "circular" | "echo";

function beginsWith(words: string[], label: string): boolean {
  const phrase = `${words.join(" ")} `;
  return phrase.startsWith(`${label} `) || phrase.startsWith(`${label}s `);
}

function predicate(words: string[], position: number, grammar: Grammar) {
  let first = position + 1;
  while (first + 1 < words.length && grammar.skip.has(words[first] ?? "")) first++;
  return words.slice(first);
}

function mentions(subject: string[], label: string) {
  const domain = ` ${subject.join(" ")} `;
  return [label, `${label}s`].some((form) => domain.includes(` ${form} `));
}

function categorySubject(subject: string[], label: string, rules: Grammar) {
  if (beginsWith(subject, label)) return true;
  return rules.articles.has(subject[0] ?? "") && beginsWith(subject.slice(1), label);
}

function evaluate(
  label: string,
  words: string[],
  rules: Grammar,
  children: string[],
): Result | undefined {
  for (const [index, word] of words.entries()) {
    if (!rules.links.has(word)) continue;
    if (!beginsWith(predicate(words, index, rules), label)) continue;
    const subject = words.slice(0, index);
    if (rules.thirdPerson.has(subject.at(-1) ?? "") || !mentions(subject, label)) continue;
    const text = subject.join(" ");
    if (categorySubject(subject, label, rules)) return "circular";
    return children.some((child) => text.endsWith(child)) ? undefined : "echo";
  }
  return;
}

function verdict(name: string, matches: string[], advice: string) {
  return gateResult(
    name,
    !matches.length,
    matches.length ? advice : "The demonstration adds information.",
    matches.slice(0, 4),
  );
}

export function checkExampleReasoning(script: string, term: string, childTerms: readonly string[]) {
  const vocabulary = (name: string) => labelAlternatives(name).map(norm).filter(Boolean);
  const labels = vocabulary(term);
  const subtypes = childTerms.flatMap(vocabulary);
  const syntax = inSpanish() ? spanish : english;
  const results: Record<Result, string[]> = { circular: [], echo: [] };
  for (const line of splitOnTerminators(script)) {
    const words = norm(line).split(" ");
    const flags = labels.map((label) => evaluate(label, words, syntax, subtypes));
    if (flags.includes("circular")) results.circular.push(line.trim());
    else if (flags.includes("echo")) results.echo.push(line.trim());
  }
  return {
    circular: verdict(
      "selfReferentialCase",
      results.circular,
      "Show the deciding feature instead of repeating the category as the subject.",
    ),
    echo: verdict(
      "caseRepeatsName",
      results.echo,
      "The case name gives away its classification. Check that the explanation still does the work.",
    ),
  };
}
