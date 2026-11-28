import { MAX_REQUEUES_PER_ROUND, REQUEUE_GAP, SIMULACRO } from '../config';
import { dayKey } from './dates';
import { isMastered, isPendingMistake, type Progress } from './progress';

export type Rng = () => number;

export function shuffle<T>(items: readonly T[], rng: Rng): T[] {
  const a = [...items];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [a[i], a[j]] = [a[j]!, a[i]!];
  }
  return a;
}

/**
 * Daily practice round: up to half pending mistakes (they come back every day until mastered),
 * then mostly unseen questions, then questions still being learned, then mastered ones.
 */
export function buildPracticeRound(ids: readonly string[], p: Progress, now: number, size: number, rng: Rng): string[] {
  const today = dayKey(now);
  const st = (id: string) => p.questions[id];
  const creditedToday = (id: string) => st(id)?.lastCorrectDay === today;
  const byMistake = (a: string, b: string) => st(a)!.streak - st(b)!.streak || (st(b)!.lastWrongAt ?? 0) - (st(a)!.lastWrongAt ?? 0);
  const byOldest = (a: string, b: string) => st(a)!.lastAt - st(b)!.lastAt;

  const mistakes = ids.filter((id) => isPendingMistake(st(id)));
  const learning = ids.filter((id) => st(id) && !isPendingMistake(st(id)) && !isMastered(st(id)));
  const mistakesDue = mistakes.filter((id) => !creditedToday(id)).sort(byMistake);
  const unseen = shuffle(ids.filter((id) => !st(id)), rng);
  const learningDue = learning.filter((id) => !creditedToday(id)).sort(byOldest);

  const picked: string[] = [];
  const take = (from: string[], n: number) => {
    while (n-- > 0 && from.length && picked.length < size) picked.push(from.shift()!);
  };
  take(mistakesDue, Math.ceil(size / 2));
  take(unseen, Math.ceil((size - picked.length) * 0.7));
  take(learningDue, size);
  take(unseen, size);
  take(mistakesDue, size);
  take(mistakes.filter(creditedToday).sort(byMistake), size);
  take(learning.filter(creditedToday).sort(byOldest), size);
  take(ids.filter((id) => isMastered(st(id))).sort(byOldest), size);
  return shuffle(picked, rng);
}

/** "Repasar errores": only pending mistakes, the ones not yet answered right today first. */
export function buildReviewRound(ids: readonly string[], p: Progress, now: number, size: number): string[] {
  const today = dayKey(now);
  const st = (id: string) => p.questions[id]!;
  return ids
    .filter((id) => isPendingMistake(p.questions[id]))
    .sort(
      (a, b) =>
        Number(st(a).lastCorrectDay === today) - Number(st(b).lastCorrectDay === today) ||
        (st(b).lastWrongAt ?? 0) - (st(a).lastWrongAt ?? 0),
    )
    .slice(0, size);
}

export const pendingMistakes = (ids: readonly string[], p: Progress): number =>
  ids.reduce((n, id) => n + Number(isPendingMistake(p.questions[id])), 0);

/** Re-inserts a missed question a few positions later in the current round. */
export function requeueAfterMiss(queue: readonly string[], index: number, counts: Readonly<Record<string, number>>) {
  const id = queue[index]!;
  if ((counts[id] ?? 0) >= MAX_REQUEUES_PER_ROUND) return { queue: [...queue], counts: { ...counts } };
  const at = Math.min(index + 1 + REQUEUE_GAP, queue.length);
  return { queue: [...queue.slice(0, at), id, ...queue.slice(at)], counts: { ...counts, [id]: (counts[id] ?? 0) + 1 } };
}

export function buildSimulacro(ids: readonly string[], rng: Rng): string[] {
  return shuffle(ids, rng).slice(0, SIMULACRO.questions);
}

/** Pass mark, scaled down only when the bank is smaller than a full simulacro. */
export function passMark(total: number): number {
  if (total >= SIMULACRO.questions) return SIMULACRO.passCorrect;
  return Math.ceil((SIMULACRO.passCorrect * total) / SIMULACRO.questions);
}
