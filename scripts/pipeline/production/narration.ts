import type { DesignMode } from "../../../src/pipeline/prompts/design-schema.ts";
import type { InstructionPlan } from "../../../src/pipeline/prompts/instruction-plan.ts";
import { pairedGuidance, reasoningGuide } from "../../../src/pipeline/prompts/worked-example.ts";

const focusedNarration = [
  "Use three paragraphs. Keep the explanation under 100 words. Let the reasoning decide how much space each part needs.",
  "First, name the idea and supply a self-contained definition. Give the decisive feature and explain any condition needed to understand it. If the facts supply a category or a cause, make that relationship clear in ordinary words.",
  "Second, work the approved case in design.demonstration once. Start at the decision. Put the goal and givens together, show the action and result, and say why the rule fits. Aim for 25 to 40 words. Spend more when a step would otherwise be missing. Cut scene setting and repeated instructions.",
  "Third, name the idea and state what changes the decision. When a contrast is assigned, name both terms and tell how the same feature separates them. Otherwise teach the supported limit, correction or consequence. Make this paragraph useful on its own. No new case or unsupported facts.",
].join("\n");

function declarativeNarration(shortClips: boolean, paired: boolean) {
  if (paired) return pairedGuidance;
  return [
    shortClips
      ? "Use three paragraphs within the clip budget. Give each new sentence a new job. Keep the name for each object consistent."
      : "Use three paragraphs under 100 words in total. Give each new sentence a new job. Keep the name for each object consistent.",
    "Begin by naming the idea, defining it and explaining how it works. Explain the deciding condition or relationship in the selected facts. If the facts place the term in a wider category, make that connection understandable to a beginner.",
    "In paragraph two, start with the event or given in design.demonstration. State it directly. Avoid asking listeners to imagine, picture or suppose anything. If the situation is hypothetical, use a plain conditional or an unnamed everyday case. Combine the setting and purpose where possible. State what happens and how the decisive fact explains it. Use the case once. Prefer one or two clear sentences, with more only when the reasoning needs them.",
    "Close with a rule that works on a changed case. Name the term. In a comparison, name both terms and say exactly which feature distinguishes them. Otherwise state the supported limit, correction or consequence. The closing paragraph must stand alone. Never add a second case.",
  ].join("\n");
}

export function narrationFor(
  plan: InstructionPlan,
  mode: DesignMode,
  topic: boolean,
  shortClips = false,
) {
  const demo = plan.design?.demonstration;
  return [
    ...(plan.reasoning ? [reasoningGuide(plan.reasoning)] : []),
    ...(plan.applicationIds
      ? [
          "For the sources in applicationIds, state the rule a different case would need. Explain the condition and its consequence in words that still work if the people, objects or numbers change. Make clear when it applies. Keep specific facts specific. Do not ask the listener to infer a general rule from the story. Replace redundant wording to make room for the rule.",
        ]
      : []),
    plan.modeling === "declarative"
      ? declarativeNarration(shortClips, !!demo?.nonExample)
      : demo && mode === "focused"
        ? focusedNarration
        : demo
          ? "Use three paragraphs. First, name the idea and explain what it does in everyday language. Second, teach the one case in design.demonstration. Give the starting situation, the task, the action and its result, with the reason each step follows. Make the link to the idea audible. Third, name the idea again and teach the deciding difference. Name both terms when the evidence contrasts them. End with a rule the learner can use without the example. Introduce neither extra facts nor additional examples."
          : topic
            ? "Use three short paragraphs. State the meaning directly. In the middle show one operation in order and explain why it works. Use only the assigned case or an action already in the facts. No new numbers, characters or setting. Close with the difference a learner can use. The close must stand alone. Stop as soon as the idea is clear. Aim for 45 to 65 words."
            : "Make the big idea clear. Distinguish the members without repeating their worked examples.",
  ];
}
