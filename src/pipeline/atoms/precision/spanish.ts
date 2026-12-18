const CONDITION =
  /^(?:(?:solo |aun |incluso )?(?:si|cuando)|siempre que|salvo que|a menos que|entre|antes de|después de|durante|en|con|sin|bajo|para|a|al|por (?:encima|debajo) de) [^,;!?]+(?=,)/iu;
const LIMIT =
  /(?:^|[^\p{L}])(?:no|nunca|sin|solo|sólo|únicamente|quizá|tal vez|pueden?|podrían?|deben?|algun[oa]s?|tod[oa]s?|ningún|siempre|a veces|generalmente|casi|aproximadamente|al menos|a lo sumo|hasta|más de|menos de|por (?:encima|debajo) de)$/iu;
const TRAILING =
  /^(?:(?:solo |aun |incluso )?(?:si|cuando)|siempre que|salvo que|a menos que|en|para|con|sin|entre|de|del|a|al|desde|hasta|durante|antes de|después de|bajo|por)\s+/iu;
const MEASURE =
  /^(?:(?:kilo|mili|centi|micro|nano)?(?:metro|gramo|litro)s?|grados?|segundos?|minutos?|horas?|días?|meses|años?|veces|por ciento)(?!\p{L})/iu;
const VAGUE =
  /\b(?:tiene (?:gran )?importancia|es (?:muy )?(?:importante|esencial|útil)|influy[eó] en|afecta a|desempeña un papel|tiene (?:varios|muchos) (?:usos|efectos|beneficios))\b/iu;
const REFERENCE = /^(?:esto|eso|aquello|él|ella|ellos|ellas|este|esta|estos|estas|su|sus)\s/iu;
const LINK = /\s+(?:y luego|y|e|pero|mientras que|sin embargo)\s+|,\s*(?:pero|mientras que)\s+/giu;
const PREDICATE =
  /^(?:es|son|se|hay|fue|(?:está|tiene|puede|debe|era|hierve|aumenta|disminuye|baja|sube|cae|crece|absorbe|libera|alimenta|produce|almacena|transforma|conserva|retiene|procesa|cambia)n?|\p{L}{3,}(?:aron|ieron|ió|ó))$/iu;
const NEGATIVE = /^(?:nunca|no|tampoco|jamás)$/iu;
const MODAL = /^(?:puede|debe)n?$/iu;
const INFINITIVE = /^\p{L}{2,}(?:ar|er|ir)(?:se)?$/iu;

export const spanishCondition = (text: string) => CONDITION.exec(text)?.[0] ?? "";
export const clippedSpanishPrefix = (text: string) => LIMIT.test(text);
export const clippedSpanishSuffix = (text: string) => TRAILING.test(text);
export const spanishMeasure = (text: string) => MEASURE.exec(text.trimStart())?.[0] ?? "";

function subjectOf(text: string) {
  const words = text.trim().split(/\s+/u);
  const predicate = words.findIndex((word) => PREDICATE.test(word));
  if (predicate < 1) return null;
  const negated = NEGATIVE.test(words[predicate - 1] ?? "");
  const subject = words.slice(0, predicate - Number(negated)).join(" ");
  const verb = words[predicate] ?? "";
  const modal =
    !negated && MODAL.test(verb) && INFINITIVE.test(words[predicate + 1] ?? "") ? verb : "";
  return { subject, modal };
}

function startsClause(right: string, modal: string) {
  if (/^(?:con|sin|de|del|que|para)\s/iu.test(right)) return false;
  const words = right.match(/\p{L}+/gu) ?? [];
  return words.some((word) => PREDICATE.test(word)) || (modal && INFINITIVE.test(words[0] ?? ""));
}

export function spanishClauses(text: string) {
  const parts: string[] = [];
  let start = 0;
  for (const { 0: link, index } of text.matchAll(LINK)) {
    const left = text.slice(start, index).trim().replace(/,$/u, "");
    const right = text.slice(index + link.length).trim();
    const head = subjectOf(parts[0] ?? left);
    if (!head || /\b(?:si|cuando|entre)\s/iu.test(left)) continue;
    if (!startsClause(right, head.modal)) continue;
    parts.push(left);
    start = index + link.length;
  }
  if (!parts.length) return null;
  parts.push(text.slice(start).trim());
  const head = subjectOf(parts[0] ?? "");
  if (!head?.subject) return parts;
  return parts.map((part, i) => {
    if (!i) return part;
    const [start = "", next = ""] = part.match(/\p{L}+/gu) ?? [];
    if (head.modal && INFINITIVE.test(start)) return [head.subject, head.modal, part].join(" ");
    return PREDICATE.test(NEGATIVE.test(start) ? next : start) ? `${head.subject} ${part}` : part;
  });
}

export function spanishRefinement(text: string) {
  if (REFERENCE.test(text)) return "name the subject";
  if (VAGUE.test(text) && !/\d/u.test(text)) return "make the claim specific";
  return null;
}
