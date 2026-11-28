import { describe, expect, it } from 'vitest';
import { answerFingerprint, emptyProgress, exportProgress, importProgress, isMastered, isPendingMistake, reconcileProgress, recordAnswer, type Progress } from './progress';
import { buildPracticeRound, buildReviewRound, passMark, pendingMistakes, requeueAfterMiss } from './selection';
import { dayStreak, masteryScore, readiness } from './stats';

const day = (d: number, h = 10) => new Date(2026, 10, d, h).getTime();
const seq = (...answers: [string, boolean, number][]) =>
  answers.reduce((p, [id, ok, t]) => recordAnswer(p, id, ok, t), emptyProgress());
const rng = () => 0.42;

describe('mastery', () => {
  it('needs 3 correct answers in a row on different days', () => {
    let p = seq(['q', true, day(1)], ['q', true, day(1, 18)]);
    expect(p.questions.q!.streak).toBe(1);
    p = recordAnswer(p, 'q', true, day(2));
    expect(isMastered(p.questions.q)).toBe(false);
    p = recordAnswer(p, 'q', true, day(3));
    expect(isMastered(p.questions.q)).toBe(true);
  });

  it('resets on a miss, even after mastery', () => {
    let p = seq(['q', true, day(1)], ['q', true, day(2)], ['q', true, day(3)], ['q', false, day(4)]);
    expect(isMastered(p.questions.q)).toBe(false);
    expect(isPendingMistake(p.questions.q)).toBe(true);
    p = recordAnswer(p, 'q', true, day(4, 12));
    expect(p.questions.q!.streak).toBe(1);
  });

  it('counts a correct answer right after a same-day miss as day one', () => {
    const p = seq(['q', false, day(1)], ['q', true, day(1, 11)], ['q', true, day(2)], ['q', true, day(3)]);
    expect(isMastered(p.questions.q)).toBe(true);
    expect(isPendingMistake(p.questions.q)).toBe(false);
  });

  it('tracks daily activity', () => {
    const p = seq(['a', true, day(1)], ['b', false, day(1)], ['a', true, day(2)]);
    expect(p.days['2026-11-01']).toEqual({ answered: 2, correct: 1 });
    expect(p.days['2026-11-02']).toEqual({ answered: 1, correct: 1 });
  });
});

describe('practice round', () => {
  const ids = Array.from({ length: 30 }, (_, i) => `q${i}`);

  it('fills up to half the round with pending mistakes', () => {
    const p = seq(...ids.slice(0, 8).map((id) => [id, false, day(1)] as [string, boolean, number]));
    const round = buildPracticeRound(ids, p, day(2), 10, rng);
    expect(round).toHaveLength(10);
    expect(new Set(round).size).toBe(10);
    expect(round.filter((id) => isPendingMistake(p.questions[id]))).toHaveLength(5);
  });

  it('prefers unseen questions over mastered ones', () => {
    let p: Progress = emptyProgress();
    for (const d of [1, 2, 3]) for (const id of ids.slice(0, 25)) p = recordAnswer(p, id, true, day(d));
    const round = buildPracticeRound(ids, p, day(4), 10, rng);
    expect(round.filter((id) => ids.slice(25).includes(id))).toHaveLength(5);
  });

  it('still brings back mistakes already answered right today, before mastered questions', () => {
    const small = ['a', 'b', 'c'];
    let p = seq(['a', false, day(1)], ['a', true, day(1, 11)]);
    for (const d of [1, 2, 3]) for (const id of ['b', 'c']) p = recordAnswer(p, id, true, day(d));
    expect(buildPracticeRound(small, p, day(3, 12), 1, rng)).toEqual(['a']);
  });

  it('ignores progress for questions no longer in the bank', () => {
    const p = seq(['gone', false, day(1)]);
    expect(buildPracticeRound(['a', 'b'], p, day(2), 5, rng).sort()).toEqual(['a', 'b']);
    expect(pendingMistakes(['a', 'b'], p)).toBe(0);
  });
});

describe('review round', () => {
  it('contains only unmastered missed questions, not-yet-fixed-today first', () => {
    let p = seq(['a', false, day(1)], ['b', false, day(1)], ['c', true, day(1)], ['b', true, day(2)]);
    p = recordAnswer(p, 'd', false, day(2, 9));
    expect(buildReviewRound(['a', 'b', 'c', 'd'], p, day(2, 12), 10)).toEqual(['d', 'a', 'b']);
  });
});

describe('requeueAfterMiss', () => {
  it('brings the missed question back a few positions later, at most twice per round', () => {
    let r = requeueAfterMiss(['x', 'a', 'b', 'c', 'd'], 0, {});
    expect(r.queue).toEqual(['x', 'a', 'b', 'c', 'x', 'd']);
    r = requeueAfterMiss(r.queue, 4, r.counts);
    expect(r.queue).toEqual(['x', 'a', 'b', 'c', 'x', 'd', 'x']);
    expect(requeueAfterMiss(r.queue, 6, r.counts).queue).toHaveLength(7);
  });
});

describe('stats', () => {
  it('counts the daily-goal streak and keeps it alive until today ends', () => {
    let p: Progress = { ...emptyProgress(), dailyGoal: 2 };
    for (const d of [1, 2, 3]) p = recordAnswer(recordAnswer(p, 'a', true, day(d)), 'b', true, day(d));
    expect(dayStreak(p, '2026-11-04')).toEqual({ days: 3, todayDone: false });
    expect(dayStreak(p, '2026-11-03')).toEqual({ days: 3, todayDone: true });
    expect(dayStreak(p, '2026-11-05')).toEqual({ days: 0, todayDone: false });
  });

  it('gives partial mastery credit and blends in recent simulacros', () => {
    const p = seq(['a', true, day(1)], ['a', true, day(2)], ['a', true, day(3)], ['b', true, day(3)]);
    expect(masteryScore(['a', 'b'], p)).toBeCloseTo((1 + 1 / 3) / 2);
    expect(readiness(['a'], p).value).toBeCloseTo(0.4);
    const withSims = { ...p, sims: [{ at: 0, correct: 20, total: 40, passed: false }, { at: 1, correct: 40, total: 40, passed: true }] };
    expect(readiness(['a'], withSims)).toMatchObject({ simAvg: 0.75, value: 0.4 + 0.6 * 0.75 });
  });

  it('scales the pass mark only for banks smaller than a simulacro', () => {
    expect(passMark(40)).toBe(34);
    expect(passMark(12)).toBe(11);
  });
});

describe('bank updates', () => {
  const q = { question: '¿Velocidad máxima en avenidas?', options: ['40', '60', '80'], optionImages: null, answerIndex: 1 };

  it('resets mastery and flags for review when the answer content changed', () => {
    const fp = answerFingerprint(q);
    let p = emptyProgress();
    for (const d of [1, 2, 3]) p = recordAnswer(p, 'q', true, day(d), fp);
    expect(isMastered(p.questions.q)).toBe(true);
    expect(reconcileProgress(p, new Map([['q', fp]]))).toBe(p);
    const changed = reconcileProgress(p, new Map([['q', answerFingerprint({ ...q, options: ['40', '80', '60'] })]]));
    expect(isMastered(changed.questions.q)).toBe(false);
    expect(isPendingMistake(changed.questions.q)).toBe(true);
  });
});

describe('export/import', () => {
  it('round-trips and drops malformed entries', () => {
    const p = seq(['a', false, day(1)]);
    expect(importProgress(exportProgress(p, day(1)))).toEqual(p);
    const messy = JSON.stringify({ v: 1, questions: { a: { seen: 'x', wrong: 2 }, b: 7 }, days: { nope: {} }, sims: [{}] });
    expect(importProgress(messy).questions).toEqual({ a: { seen: 0, correct: 0, wrong: 2, streak: 0, lastCorrectDay: null, lastAt: 0, lastWrongAt: null } });
  });
  it('rejects files that are not progress', () => {
    expect(() => importProgress('{"hello":1}')).toThrow();
  });
});
