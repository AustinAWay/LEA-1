import { norm } from "../course/term-variants.ts";
import { inSpanish } from "../language.ts";
import { TOPIC_BEATS } from "./beat-spacing.ts";
import { targetMatchers } from "./concept-names.ts";
import { gateResult } from "./gate-result.ts";
import { firstSentence, paragraphsOf } from "./text.ts";
import type { GateResult } from "./types.ts";

interface ClosingSubject {
  term: string;
  alternates: readonly string[];
  otherTerms: readonly string[];
}

const windowSize = 6;
const gate = "independentClose";

function firstMention(sentence: string, concept: ClosingSubject): "target" | "peer" | "missing" {
  const words = norm(sentence).split(" ");
  const { term, alternates, otherTerms } = concept;
  const names = [term, ...alternates, ...otherTerms].map(norm);
  const width = names.reduce((n, label) => Math.max(n, label.split(" ").length), windowSize);
  const excerpt = words.slice(0, windowSize + width).join(" ");
  const limit = words.slice(0, windowSize).join(" ").length;
  const target = targetMatchers(term, alternates, otherTerms);
  const signature = new Set(target.map((re) => re.source));
  let start = limit;
  for (const regex of target) {
    const at = excerpt.search(regex);
    if (at >= 0 && at < start) start = at;
  }
  const peerFirst = otherTerms.some((label) => {
    if (norm(label) === names[0]) return false;
    return targetMatchers(label, [], otherTerms).some((expression) => {
      const at = excerpt.search(expression);
      return at >= 0 && at < start && !signature.has(expression.source);
    });
  });
  if (peerFirst) return "peer";
  return start === limit ? "missing" : "target";
}

const directingVerbs = new Set("described discussed listed mentioned named see shown".split(" "));
const literalHeight =
  /^(?:a(?:n|verage)?|freezing|ground|its|normal|sea|that|the(?:ir)?|this|zero|\d)/i;
const pointer = new Set(["the", "this", "that", "those", "these"]);

function precedingReference(text: string): string | undefined {
  for (const match of text.matchAll(/\babove\b/gi)) {
    const left = text.slice(0, match.index).toLowerCase();
    const trail =
      left
        .match(/(?:\b[\w-]+\s+){1,5}$/)?.[0]
        .trim()
        .split(/\s+/) ?? [];
    const last = trail.at(-1);
    if (last && directingVerbs.has(last)) return match[0];
    const next = text.substring(match.index + match[0].length).match(/^\s+(\S+)/)?.[1];
    if (next && literalHeight.test(next)) continue;
    if (trail.slice(0, -1).some((word) => pointer.has(word))) return match[0];
  }
  return;
}

function dependencies(body: string): string[] {
  const references = new Set<string>();
  const cue = /\b(?:this|that|those|these)\s+(\w+)\b/gi;
  const scenes = new Set("case example image picture scenario scene story".split(" "));
  for (const found of body.matchAll(cue)) {
    if (scenes.has(found[1]?.toLowerCase() ?? "")) {
      references.add(found[0]);
      break;
    }
  }
  const above = precedingReference(body);
  if (above) references.add(above);
  const history = body.match(/\bas\s+(?:you|we)\s+(?:just\s+)?(?:mentioned|noted|said|saw)\b/i);
  if (history) references.add(history[0]);
  if (inSpanish()) {
    const scene = body.match(
      /\b(?:(?:aquel|ese|este) (?:caso|ejemplo|escenario)|(?:aquella|esa|esta) (?:escena|historia|imagen)|(?:la escena|el (?:ejemplo|caso)) anterior)\b/iu,
    );
    const previous = body.match(
      /\bcomo (?:ya )?(?:acabamos de ver|dijimos|viste|vimos|se (?:dijo|explicó|vio) antes)(?!\p{L})/iu,
    );
    if (scene) references.add(scene[0]);
    if (previous) references.add(previous[0]);
  }
  return Array.from(references, (fragment) => `Requires earlier context: “${fragment}”`);
}

export function checkClosingContext(script: string, concept: ClosingSubject): GateResult {
  const sections = paragraphsOf(script);
  const closing = sections.at(-1);
  if (sections.length !== TOPIC_BEATS || !closing) {
    return gateResult(gate, false, "Separate the three sections before checking the closing clip.");
  }
  const opener = firstSentence(closing);
  const subject = firstMention(opener, concept);
  const findings = dependencies(closing);
  if (subject !== "target") {
    const issue =
      subject === "peer"
        ? "Another term comes first"
        : "Subject missing from the opening six words";
    findings.unshift(`${issue}: “${opener.slice(0, 140)}”`);
  }
  const valid = findings.length === 0;
  const message = valid
    ? `The last clip identifies ${concept.term} independently.`
    : `Introduce ${concept.term} first. Make the last clip intelligible without replaying earlier material.`;
  return gateResult(gate, valid, message, findings);
}
