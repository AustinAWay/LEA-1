const segmenter = new Intl.Segmenter("es", { granularity: "sentence" });
const wordsOf = (text: string) =>
  text
    .normalize("NFC")
    .toLowerCase()
    .match(/\p{L}+/gu) ?? [];
const spanish = new Set(
  "de del la el que los las en por para sin con un una unos unas y o si se su sus es son tu tus tú al lo le les nos te me no más entre cuando como ya pero hay ser puede cada qué dónde cuál cuáles cómo cuándo quién cuánto cuántos porque hace ha así dos".split(
    " ",
  ),
);
const english = new Set(
  "the an when where what which why how that those these your their this if we you they she it can could should will would be been is are were was have had its to and as or with from of without for in on at into by than then both each only some all other".split(
    " ",
  ),
);

function punctuation(text: string) {
  for (const [open, close] of [
    ["¿", "?"],
    ["¡", "!"],
  ] as const) {
    let inside = false;
    for (const letter of text) {
      if (letter !== open && letter !== close) continue;
      if (inside === (letter === open)) return "Empareja los signos de apertura y cierre.";
      inside = !inside;
    }
    if (inside) return "Falta el signo de cierre.";
  }
  return null;
}

export function spanishProse(text: string): string | null {
  const prose = text.replace(/\x60[^\x60]*\x60/gu, "");
  const signs = punctuation(prose);
  if (signs) return signs;
  const words = wordsOf(prose);
  const signals = words.filter((word) => spanish.has(word) || /[ñáéíóúü]/u.test(word)).length;
  const foreign = words.filter((word) => english.has(word)).length;
  if ((words.length >= 10 && !signals) || (foreign >= 2 && foreign > signals))
    return "Escribe en español natural. Conserva los términos técnicos y nombres propios.";
  for (const { segment } of segmenter.segment(prose)) {
    const tokens = wordsOf(segment);
    const count = tokens.filter((word) => english.has(word)).length;
    if (count >= 2 && count > tokens.filter((word) => spanish.has(word)).length)
      return "Revisa la oración en inglés y expresa la idea en español.";
  }
  return null;
}

function syllables(word: string) {
  const pronounced = word
    .replace(/([qg])u(?=[eiéí])/gu, "$1")
    .replace(/y$/u, "i")
    .replaceAll("h", "");
  const nuclei = pronounced.match(
    /[iuü][aeoáéó][iuü]|[aeoáéó][iuü]|[iuü][aeoáéó]|[iuü][iuü]|[aeiouáéíóúü]/gu,
  );
  return Math.max(1, nuclei?.length ?? 0);
}

export function spanishReadability(text: string) {
  const words = wordsOf(text);
  const sentences = [...segmenter.segment(text)].filter((s) => /\p{L}/u.test(s.segment)).length;
  const total = words.reduce((sum, word) => sum + syllables(word), 0);
  const score =
    !words.length || !sentences
      ? 0
      : 206.835 - (62.3 * total) / words.length - words.length / sentences;
  return { score: Number(score.toFixed(1)), syllables: total, words: words.length, sentences };
}
