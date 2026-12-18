import type { ScriptFormat } from "../config.ts";
import { inSpanish } from "../language.ts";
import {
  type MessagePattern,
  parsePrompt,
  promptDirectory,
  readMessagePattern,
  readPrompt,
  substitute,
} from "../llm/prompt-file.ts";
import { promptFileFor } from "./topic-type.ts";
import { courseField, wrapUntrusted } from "./untrusted.ts";

export type { MessagePattern };
export const PROMPTS_DIR = promptDirectory;

export const PROMPT_FILES = {
  topicRules: "writing/instruction.md",
  lesson: "writing/recap.md",
  guardrails: "writing/checklist.md",
} as const;

function verbatim(value: string) {
  return value;
}

export const WRITER_FORMATS = {
  "short-video": {
    lesson: "writing/orientation.md",
    topic: () => "writing/clip.md",
    guardrails: "writing/clip-checklist.md",
    field: verbatim,
    atoms: verbatim,
    source: verbatim,
  },
  course: {
    ...PROMPT_FILES,
    topic: promptFileFor,
    field: courseField,
    atoms: (value: string) => wrapUntrusted("atoms", value),
    source: (value: string) => wrapUntrusted("passage", value),
  },
};

function trim({ system, inputPattern }: MessagePattern): MessagePattern {
  return { system: system.trimStart(), inputPattern: inputPattern.trimEnd() };
}

export const separateMessages = (raw: string, label: string) =>
  trim(parsePrompt(raw, `separateMessages: ${label}`));

export const readMessagePair = (file: string) => trim(readMessagePattern(file));

export const topicRulesText = () => readPrompt(PROMPT_FILES.topicRules).trim();

export function guardrailsText(format: ScriptFormat = "course") {
  const checklist = readPrompt(WRITER_FORMATS[format].guardrails).trim();
  return inSpanish() ? checklist.replaceAll("ordinary English", "ordinary Spanish") : checklist;
}

export const fillTemplate = (source: string, fields: Record<string, string>, label: string) =>
  substitute(source, fields, label, false);
