import { EXAM_DATE, MASTERY_STREAK } from '../config';
import type { BankQuestion, BankTopic } from './bank-types';
import { addDays, daysBetween } from './dates';
import { isMastered, type Progress } from './progress';

/** Consecutive days meeting the daily goal. Today counts once met; until then the streak is still alive. */
export function dayStreak(p: Progress, today: string): { days: number; todayDone: boolean } {
  const met = (day: string) => (p.days[day]?.answered ?? 0) >= p.dailyGoal;
  const todayDone = met(today);
  let day = todayDone ? today : addDays(today, -1);
  let days = 0;
  while (met(day)) {
    days++;
    day = addDays(day, -1);
  }
  return { days, todayDone };
}

/** 0..1 with partial credit: each correct day in the mastery streak counts 1/3 of a question. */
export function masteryScore(ids: readonly string[], p: Progress): number {
  if (!ids.length) return 0;
  const sum = ids.reduce((acc, id) => acc + Math.min(p.questions[id]?.streak ?? 0, MASTERY_STREAK) / MASTERY_STREAK, 0);
  return sum / ids.length;
}

export const masteredCount = (ids: readonly string[], p: Progress): number =>
  ids.reduce((n, id) => n + Number(isMastered(p.questions[id])), 0);

export interface TopicStat {
  id: string;
  name: string;
  total: number;
  mastered: number;
  score: number;
}

export function topicStats(questions: readonly BankQuestion[], topics: readonly BankTopic[], p: Progress): TopicStat[] {
  const names = new Map(topics.map((t) => [t.id, t.name]));
  const order = new Map(topics.map((t, i) => [t.id, i]));
  const groups = new Map<string, string[]>();
  for (const q of questions) groups.set(q.topic, [...(groups.get(q.topic) ?? []), q.id]);
  return [...groups.entries()]
    .sort(([a], [b]) => (order.get(a) ?? 1e9) - (order.get(b) ?? 1e9) || a.localeCompare(b))
    .map(([id, ids]) => ({ id, name: names.get(id) ?? id, total: ids.length, mastered: masteredCount(ids, p), score: masteryScore(ids, p) }));
}

export interface Readiness {
  value: number;
  mastery: number;
  simAvg: number | null;
  label: string;
}

/** 40% mastery, 60% average of the last 3 simulacros. Without simulacros it caps at 40%. */
export function readiness(ids: readonly string[], p: Progress): Readiness {
  const mastery = masteryScore(ids, p);
  const recent = p.sims.slice(-3);
  const simAvg = recent.length ? recent.reduce((a, s) => a + s.correct / s.total, 0) / recent.length : null;
  const value = 0.4 * mastery + 0.6 * (simAvg ?? 0);
  const label = value >= 0.9 ? '¡Listo para rendir!' : value >= 0.7 ? 'Casi listo' : value >= 0.4 ? 'En camino' : 'Arrancando';
  return { value, mastery, simAvg, label };
}

export const daysUntilExam = (today: string): number => daysBetween(today, EXAM_DATE);
