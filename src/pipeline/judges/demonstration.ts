import { toCardinal } from "n2words/es";
import { cardinal } from "../display/numbers.ts";
import { gateResult } from "../gates/gate-result.ts";
import { paragraphsOf } from "../gates/text.ts";
import { inSpanish } from "../language.ts";
import type { InstructionPlan } from "../prompts/instruction-plan.ts";

const cardinals = new Map(
  Array.from({ length: 100 }, (_, value) => [cardinal(value), String(value)]),
);

const spanishCardinals = new Map<string, string>();
for (let value = 0; value < 100; value++) {
  const name = toCardinal(value);
  spanishCardinals.set(name, String(value));
  if (name.endsWith("uno")) {
    spanishCardinals.set(toCardinal(value, { gender: "feminine" }), String(value));
    spanishCardinals.set(
      name.replace(/veintiuno$/u, "veintiún").replace(/uno$/u, "un"),
      String(value),
    );
  }
}

const spanishNumbers =
  /\d+(?:[.,]\d+)?|(?:treinta|cuarenta|cincuenta|sesenta|setenta|ochenta|noventa) y (?:un[ao]?|dos|tres|cuatro|cinco|seis|siete|ocho|nueve)(?!\p{L})|\p{L}+(?:-\p{L}+)?/gu;

function quantities(text: string) {
  const found = new Set<string>();
  const spanish = inSpanish();
  const tokens = spanish ? spanishNumbers : /\d+(?:\.\d+)?|[a-z]+(?:-[a-z]+)?/gu;
  const words = text.normalize().toLowerCase().match(tokens) ?? [];
  for (const word of words) {
    const first = word.split("-")[0] ?? "";
    const value = /^\d/u.test(word)
      ? word.replace(",", ".")
      : ((spanish ? spanishCardinals.get(word) : undefined) ??
        cardinals.get(word) ??
        cardinals.get(first));
    if (value && (value !== "1" || word === "1")) found.add(value);
  }
  return found;
}

export function demonstrationGate(plan: InstructionPlan, script: string) {
  const paragraphs = paragraphsOf(script);
  if (paragraphs.length !== plan.steps.length)
    return gateResult("demonstration", false, "Use one complete paragraph per planned move");
  const example = paragraphs[1] ?? "";
  const admitted = quantities(plan.objectives.map((o) => o.statement).join("\n"));
  const model = plan.design?.demonstration;
  if (model?.kind === "illustration") {
    const material = [model.setup, model.task, model.action, model.result].join(" ");
    for (const n of quantities(material)) admitted.add(n);
  }
  const invented = [...quantities(example)].filter((n) => !admitted.has(n));
  return gateResult(
    "demonstration",
    !invented.length,
    invented.length
      ? `The demonstration introduces unsupported quantities (${invented.join(", ")}). Work only with the supplied facts.`
      : "No new example quantities",
    invented.length ? [example] : [],
  );
}
