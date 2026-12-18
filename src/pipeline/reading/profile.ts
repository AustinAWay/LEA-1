const DEFAULT_GRADE = 9;
const MIN_GRADE = 3;
const MAX_GRADE = 16;
const INTRO_GRADE_STEP = 1;
const STRICT_VOCAB_UP_TO = 9;
const MID_VOCAB_UP_TO = 12;
const MID_VOCAB_SYLLABLES = 3;
const HIGH_VOCAB_SYLLABLES = 4;

export interface ReadingProfile {
  readonly topicFkMax: number;
  readonly introFkMax: number;
  readonly vocabMinSyllables: number;
}

interface AudienceBand {
  readonly pattern: RegExp;
  readonly grade: number;
}

const NAMED_GRADE =
  /\b(?:(?:grade|grado)\s*(\d{1,2})|(\d{1,2})(?:st|nd|rd|th|\.?[º°o])?[\s-]*(?:grade|grado))\b/iu;

const BANDS: readonly AudienceBand[] = [
  { pattern: /posgrado|doctorado|profesionales|expertos|especialistas/iu, grade: 14 },
  { pattern: /universitari[oa]s?|universidad|licenciatura/iu, grade: 12 },
  { pattern: /adult[oa]s?|trabajador[ae]s/iu, grade: 11 },
  { pattern: /secundaria|adolescentes|bachillerato/iu, grade: 9 },
  { pattern: /primaria|niñ[oa]s/iu, grade: 5 },
  { pattern: /undergrad|college|university|first[- ]year|freshman/i, grade: 12 },
  { pattern: /graduate|phd|doctoral|professional|expert|practitioner|clinician/i, grade: 14 },
  { pattern: /\badults?\b|\bworkers?\b|\bbeginners? in (?:their )?career/i, grade: 11 },
  { pattern: /high[- ]school|teen|secondary|\bAP\b|a[- ]level|\bSAT\b|\bACT\b|GCSE/i, grade: 9 },
  { pattern: /middle[- ]school|junior high|tween/i, grade: 7 },
  { pattern: /elementary|primary school|\bkids?\b|\bchildren\b/i, grade: 5 },
];

function audienceGrade(audience: string): number {
  const named = NAMED_GRADE.exec(audience);
  const stated = Number(named?.[1] ?? named?.[2]);
  if (Number.isInteger(stated) && stated > 0) return stated;
  return BANDS.find((band) => band.pattern.test(audience))?.grade ?? DEFAULT_GRADE;
}

function syllableFloor(grade: number): number {
  if (grade <= STRICT_VOCAB_UP_TO) return 1;
  return grade <= MID_VOCAB_UP_TO ? MID_VOCAB_SYLLABLES : HIGH_VOCAB_SYLLABLES;
}

export function readingProfile(audience: string | undefined): ReadingProfile {
  const grade = Math.min(MAX_GRADE, Math.max(MIN_GRADE, audienceGrade(audience ?? "")));
  return {
    topicFkMax: grade,
    introFkMax: Math.max(MIN_GRADE, grade - INTRO_GRADE_STEP),
    vocabMinSyllables: syllableFloor(grade),
  };
}
