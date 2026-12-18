import { LOCKED } from "../config.ts";
import { inSpanish } from "../language.ts";

export interface WordBudget {
  aim: number;
  cap: number;
}

const framingWords = 50;
const memberAllowance = 20;
const revisionMargin = 20;

export function overviewPacing(memberCount: number, shortClips = false): WordBudget {
  if (shortClips) {
    if (memberCount >= 3 && inSpanish()) return { aim: 68, cap: 80 };
    return LOCKED.clipBand;
  }
  const required = framingWords + memberAllowance * Math.max(memberCount, 2);
  if (memberCount < 6) {
    const aim = Math.min(required, 140);
    return { aim, cap: Math.min(aim + revisionMargin, 150) };
  }
  return { cap: required, aim: required - revisionMargin };
}
