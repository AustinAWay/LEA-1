import katex from "katex";
import * as engine from "speech-rule-engine/js/common/system.js";
import { toSpoken } from "./normalize.ts";

await engine.setupEngine({ domain: "mathspeak", locale: "es", modality: "speech" });
await engine.engineReady();

export function spanishMath(latex: string) {
  const markup = katex.renderToString(latex, { output: "mathml", throwOnError: true });
  const math = /<math[\s\S]*<\/math>/u.exec(markup)?.[0];
  if (!math) throw new Error("No MathML in the rendered formula");
  const xml = math
    .replace(/<annotation[\s\S]*?<\/annotation>/gu, "")
    .replace(/<\/?semantics>/gu, "");
  const speech = engine.toSpeech(xml).trim();
  if (!speech) throw new Error("No Spanish reading for the rendered formula");
  return toSpoken(speech, [], "es").spoken;
}
