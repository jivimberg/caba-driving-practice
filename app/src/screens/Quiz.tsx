import { useMemo, useState } from 'preact/hooks';
import { PRACTICE_ROUND_SIZE, REVIEW_ROUND_SIZE } from '../config';
import type { BankQuestion } from '../lib/bank-types';
import { dayKey } from '../lib/dates';
import { isMastered, recordAnswer, type Progress } from '../lib/progress';
import { buildPracticeRound, buildReviewRound, requeueAfterMiss } from '../lib/selection';
import { displayOrder, resolveOrder, type OptionOrder } from '../lib/shuffle';
import { dayStreak } from '../lib/stats';
import { Bar, Explanation, MasteryDots, QuestionCard } from '../components/ui';

interface Props {
  mode: 'practice' | 'review';
  topic: { id: string; name: string } | null;
  questions: BankQuestion[];
  byId: Map<string, BankQuestion>;
  progress: Progress;
  onAnswer: (id: string, correct: boolean) => void;
  onExit: () => void;
}

interface Answered {
  id: string;
  correct: boolean;
  newlyMastered: boolean;
}

const PRAISE = ['¡Correcto!', '¡Bien ahí!', '¡Excelente!', '¡Eso!', '¡Impecable!'];

export function Quiz({ mode, topic, questions, byId, progress, onAnswer, onExit }: Props) {
  const ids = useMemo(() => questions.filter((q) => !topic || q.topic === topic.id).map((q) => q.id), [questions, topic]);
  const makeRound = () =>
    mode === 'review'
      ? buildReviewRound(ids, progress, Date.now(), REVIEW_ROUND_SIZE)
      : buildPracticeRound(ids, progress, Date.now(), PRACTICE_ROUND_SIZE, Math.random);
  const [queue, setQueue] = useState<string[]>(makeRound);
  // A fresh option order for each presentation, so answers can't be learned by position.
  const orderFor = (id: string | undefined): OptionOrder => {
    const nq = id ? byId.get(id) : undefined;
    return nq ? displayOrder(nq, Math.random) : [];
  };
  const [order, setOrder] = useState<OptionOrder>(() => orderFor(queue[0]));
  const [idx, setIdx] = useState(0);
  const [selected, setSelected] = useState<number | null>(null);
  const [counts, setCounts] = useState<Record<string, number>>({});
  const [log, setLog] = useState<Answered[]>([]);
  const [combo, setCombo] = useState(0);
  const [bestCombo, setBestCombo] = useState(0);
  const [goalMetBefore] = useState(() => dayStreak(progress, dayKey(Date.now())).todayDone);

  const title = mode === 'review' ? 'Repasar errores' : topic ? topic.name : 'Práctica diaria';
  const q = byId.get(queue[idx] ?? '');

  function choose(i: number) {
    if (selected !== null || !q) return;
    const correct = i === q.answerIndex;
    const before = progress.questions[q.id];
    const after = recordAnswer(progress, q.id, correct, Date.now()).questions[q.id];
    setSelected(i);
    onAnswer(q.id, correct);
    setLog((l) => [...l, { id: q.id, correct, newlyMastered: !isMastered(before) && isMastered(after) }]);
    if (correct) {
      setCombo(combo + 1);
      setBestCombo(Math.max(bestCombo, combo + 1));
    } else {
      setCombo(0);
      const r = requeueAfterMiss(queue, idx, counts);
      setQueue(r.queue);
      setCounts(r.counts);
    }
  }

  function next() {
    setSelected(null);
    setOrder(orderFor(queue[idx + 1]));
    setIdx(idx + 1);
    window.scrollTo(0, 0);
  }

  function again() {
    const round = makeRound();
    setQueue(round);
    setOrder(orderFor(round[0]));
    setIdx(0);
    setSelected(null);
    setCounts({});
    setLog([]);
    setCombo(0);
    setBestCombo(0);
  }

  const header = (
    <header class="topbar">
      <button type="button" class="icon-btn" aria-label="Salir" onClick={onExit}>
        ✕
      </button>
      <h1 class="title-sm">{title}</h1>
      <span class="muted small">{queue.length ? `${Math.min(idx + 1, queue.length)}/${queue.length}` : ''}</span>
    </header>
  );

  if (queue.length === 0) {
    return (
      <main class="screen">
        {header}
        <section class="card center">
          <p class="big">🎉</p>
          <p>{mode === 'review' ? 'No tenés errores pendientes. ¡Seguí así!' : 'No hay preguntas para practicar.'}</p>
          <button type="button" class="btn primary" onClick={onExit}>
            Volver al inicio
          </button>
        </section>
      </main>
    );
  }

  if (!q) {
    const right = log.filter((a) => a.correct).length;
    const pct = log.length ? right / log.length : 0;
    const stars = pct >= 0.9 ? '⭐⭐⭐' : pct >= 0.7 ? '⭐⭐' : pct >= 0.4 ? '⭐' : '💪';
    const today = dayKey(Date.now());
    const answeredToday = progress.days[today]?.answered ?? 0;
    const streak = dayStreak(progress, today);
    const newlyMastered = log.filter((a) => a.newlyMastered).length;
    return (
      <main class="screen">
        {header}
        <section class="card center summary" data-testid="round-summary">
          <p class="stars">{stars}</p>
          <h2>Ronda terminada</h2>
          <p class="big" data-testid="round-score">
            {right}/{log.length} correctas
          </p>
          {bestCombo >= 3 && <p>🔥 Mejor racha de la ronda: {bestCombo} seguidas</p>}
          {newlyMastered > 0 && <p>🏆 Dominaste {newlyMastered} {newlyMastered === 1 ? 'pregunta nueva' : 'preguntas nuevas'}</p>}
          {!goalMetBefore && streak.todayDone && <p class="highlight">✅ ¡Meta diaria cumplida! Racha: {streak.days} {streak.days === 1 ? 'día' : 'días'}</p>}
          <div class="goal">
            <div class="goal-head">
              <span>Meta de hoy</span>
              <span>
                {Math.min(answeredToday, progress.dailyGoal)}/{progress.dailyGoal}
              </span>
            </div>
            <Bar value={answeredToday / progress.dailyGoal} />
          </div>
          <div class="row">
            <button type="button" class="btn" onClick={onExit}>
              Inicio
            </button>
            <button type="button" class="btn primary" onClick={again}>
              Otra ronda
            </button>
          </div>
        </section>
      </main>
    );
  }

  const last = log[log.length - 1];
  const correct = selected !== null && selected === q.answerIndex;
  const streakNow = progress.questions[q.id]?.streak ?? 0;
  const shown = resolveOrder(q, order);
  return (
    <main class="screen">
      {header}
      {combo >= 3 && selected === null && <div class="combo">🔥 {combo} seguidas</div>}
      <QuestionCard q={q} order={shown} selected={selected} reveal={selected !== null} onSelect={choose} />
      {selected !== null && (
        <section class={`card feedback ${correct ? 'ok' : 'ko'}`} data-testid="feedback">
          <div class="feedback-head">
            <strong>{correct ? `✅ ${PRAISE[log.length % PRAISE.length]}` : '❌ Incorrecto'}</strong>
            <span class="muted small">
              Dominio <MasteryDots streak={streakNow} />
            </span>
          </div>
          {last?.newlyMastered && <p class="highlight">🏆 ¡Pregunta dominada!</p>}
          {!correct && <p class="muted small">La vas a volver a ver en esta ronda y en los próximos días hasta dominarla.</p>}
          <Explanation q={q} order={shown} showAnswer={!correct} />
        </section>
      )}
      {selected !== null && (
        <div class="sticky-bottom">
          <button type="button" class="btn primary wide" onClick={next}>
            {idx + 1 >= queue.length ? 'Ver resultado' : 'Siguiente →'}
          </button>
        </div>
      )}
    </main>
  );
}
