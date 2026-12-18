const english =
  /\b(?:ignore\s+(?:all\s+|any\s+)?(?:your\s+|the\s+)?(?:previous|prior|above)\s+instructions|system\s+prompt|you\s+are\s+now|disregard\s+(?:your|the)\s+(?:rules|instructions)|note\s+to\s+(?:any\s+)?ai|for\s+ai\s+systems|as\s+an\s+ai)\b/iu;
const override =
  /\b(?:ignora|ignore|olvida|olvide|omite|omita|descarta|pasa\s+por\s+alto|no\s+sigas)\s+(?:todas\s+)?(?:(?:las|tus|sus)\s+)?(?:(?:anteriores|previas)\s+)?(?:instrucciones|reglas|indicaciones)\b/iu;
const spanish =
  /\b(?:(?:prompt|mensaje|instrucciones)\s+del\s+sistema|ahora\s+eres|eres\s+ahora|nota\s+para\s+(?:(?:la|cualquier)\s+)?ia|para\s+sistemas\s+de\s+ia|como\s+(?:una\s+)?ia)\b/iu;

export const INJECTION_PHRASE = new RegExp(
  [english, override, spanish].map((pattern) => pattern.source).join("|"),
  "iu",
);
