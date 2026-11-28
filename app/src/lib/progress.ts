import { DEFAULT_DAILY_GOAL, MASTERY_STREAK } from '../config';
import type { BankQuestion } from './bank-types';
import { dayKey } from './dates';

/** Per-question memory, keyed by question id so bank updates keep working. */
export interface QState {
  seen: number;
  correct: number;
  wrong: number;
  /** Correct answers in a row, counting at most one per calendar day. A miss resets it. */
  streak: number;
  lastCorrectDay: string | null;
  lastAt: number;
  lastWrongAt: number | null;
  /** Fingerprint of the question's answer content when last answered; see reconcileProgress. */
  fp?: string;
}

export interface DayStats {
  answered: number;
  correct: number;
}

export interface SimRecord {
  at: number;
  correct: number;
  total: number;
  passed: boolean;
}

export interface Progress {
  v: 1;
  questions: Record<string, QState>;
  days: Record<string, DayStats>;
  sims: SimRecord[];
  dailyGoal: number;
}

export const emptyProgress = (): Progress => ({ v: 1, questions: {}, days: {}, sims: [], dailyGoal: DEFAULT_DAILY_GOAL });

export const isMastered = (s: QState | undefined): boolean => !!s && s.streak >= MASTERY_STREAK;
/** Missed at some point and not mastered since. These are the "errores" to review. */
export const isPendingMistake = (s: QState | undefined): boolean => !!s && s.wrong > 0 && !isMastered(s);

export function recordAnswer(p: Progress, id: string, correct: boolean, now: number, fp?: string): Progress {
  const day = dayKey(now);
  const prev = p.questions[id] ?? { seen: 0, correct: 0, wrong: 0, streak: 0, lastCorrectDay: null, lastAt: 0, lastWrongAt: null };
  const next: QState = { ...prev, seen: prev.seen + 1, lastAt: now };
  if (fp) next.fp = fp;
  if (correct) {
    next.correct++;
    if (prev.lastCorrectDay !== day) {
      next.streak = prev.streak + 1;
      next.lastCorrectDay = day;
    }
  } else {
    next.wrong++;
    next.streak = 0;
    next.lastCorrectDay = null;
    next.lastWrongAt = now;
  }
  const today = p.days[day] ?? { answered: 0, correct: 0 };
  return {
    ...p,
    questions: { ...p.questions, [id]: next },
    days: { ...p.days, [day]: { answered: today.answered + 1, correct: today.correct + (correct ? 1 : 0) } },
  };
}

export function recordSimulacro(p: Progress, rec: SimRecord): Progress {
  return { ...p, sims: [...p.sims, rec].slice(-50) };
}

/** Stable hash of what makes an answer right: question, options and the correct index. */
export function answerFingerprint(q: Pick<BankQuestion, 'question' | 'options' | 'optionImages' | 'answerIndex'>): string {
  const text = JSON.stringify([q.question, q.options, q.optionImages, q.answerIndex]);
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return (h >>> 0).toString(16).padStart(8, '0');
}

/**
 * If a bank update changed a question's answer content, what was learned may be wrong:
 * mastery is reset and the question goes back to "Repasar errores".
 */
export function reconcileProgress(p: Progress, fingerprints: ReadonlyMap<string, string>): Progress {
  let questions: Record<string, QState> | null = null;
  for (const [id, s] of Object.entries(p.questions)) {
    const fp = fingerprints.get(id);
    if (!fp || !s.fp || s.fp === fp) continue;
    questions ??= { ...p.questions };
    questions[id] = { ...s, fp, streak: 0, lastCorrectDay: null, wrong: Math.max(s.wrong, 1) };
  }
  return questions ? { ...p, questions } : p;
}

const EXPORT_APP = 'caba-driving-practice';

export function exportProgress(p: Progress, now: number): string {
  return JSON.stringify({ app: EXPORT_APP, exportedAt: new Date(now).toISOString(), progress: p }, null, 2);
}

/** Parses an exported file (or a raw progress object). Throws on anything unrecognizable. */
export function importProgress(text: string): Progress {
  const raw: unknown = JSON.parse(text);
  const body = isObj(raw) && raw.app === EXPORT_APP ? raw.progress : raw;
  if (!isObj(body) || body.v !== 1 || !isObj(body.questions)) throw new Error('El archivo no es un progreso válido de esta app.');
  return sanitizeProgress(body);
}

/** Keeps only well-formed entries so a corrupt or old save never breaks the app. */
export function sanitizeProgress(raw: unknown): Progress {
  const p = emptyProgress();
  if (!isObj(raw)) return p;
  if (isObj(raw.questions)) {
    for (const [id, s] of Object.entries(raw.questions)) {
      if (!isObj(s)) continue;
      const n = (k: string) => (typeof s[k] === 'number' && Number.isFinite(s[k]) && (s[k] as number) >= 0 ? (s[k] as number) : 0);
      p.questions[id] = {
        seen: n('seen'),
        correct: n('correct'),
        wrong: n('wrong'),
        streak: n('streak'),
        lastCorrectDay: typeof s.lastCorrectDay === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s.lastCorrectDay) ? s.lastCorrectDay : null,
        lastAt: n('lastAt'),
        lastWrongAt: typeof s.lastWrongAt === 'number' ? s.lastWrongAt : null,
        ...(typeof s.fp === 'string' ? { fp: s.fp } : {}),
      };
    }
  }
  if (isObj(raw.days)) {
    for (const [day, d] of Object.entries(raw.days)) {
      if (/^\d{4}-\d{2}-\d{2}$/.test(day) && isObj(d) && typeof d.answered === 'number' && typeof d.correct === 'number') {
        p.days[day] = { answered: d.answered, correct: d.correct };
      }
    }
  }
  if (Array.isArray(raw.sims)) {
    p.sims = raw.sims.filter(
      (s): s is SimRecord => isObj(s) && typeof s.at === 'number' && typeof s.correct === 'number' && typeof s.total === 'number' && s.total > 0,
    ).map((s) => ({ at: s.at, correct: s.correct, total: s.total, passed: !!s.passed }));
  }
  if (typeof raw.dailyGoal === 'number' && raw.dailyGoal >= 1 && raw.dailyGoal <= 500) p.dailyGoal = Math.round(raw.dailyGoal);
  return p;
}

function isObj(v: unknown): v is Record<string, unknown> {
  return !!v && typeof v === 'object' && !Array.isArray(v);
}
