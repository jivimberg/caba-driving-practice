// Exam and app settings. The simulacro numbers are NOT officially confirmed.
export const EXAM_DATE = '2026-12-09';

export const SIMULACRO = {
  questions: 40,
  minutes: 45,
  passCorrect: 34,
  confirmed: false,
} as const;

export const DEFAULT_DAILY_GOAL = 30;
/** A question is mastered after this many correct answers in a row, each on a different day. */
export const MASTERY_STREAK = 3;
export const PRACTICE_ROUND_SIZE = 10;
export const REVIEW_ROUND_SIZE = 15;
/** A missed question comes back this many questions later in the same round. */
export const REQUEUE_GAP = 3;
export const MAX_REQUEUES_PER_ROUND = 2;

export const ORIGIN_LABELS = {
  official: 'Pregunta oficial GCBA',
  reported: 'Reportada en el examen',
  manual: 'Del manual',
} as const;

export const DOC_LABELS = {
  manual: 'Manual del conductor',
  guia: 'Guía de estudio',
} as const;
