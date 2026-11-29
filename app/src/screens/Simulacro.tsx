import { useEffect, useState } from 'preact/hooks';
import { SIMULACRO } from '../config';
import type { BankQuestion } from '../lib/bank-types';
import { resolveOrder, type OptionOrder } from '../lib/shuffle';
import { assetUrl, type ActiveSim } from '../lib/storage';
import { Explanation, QuestionCard, answerLabel } from '../components/ui';

const fmt = (ms: number) => {
  const s = Math.max(0, Math.ceil(ms / 1000));
  return `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`;
};

interface ExamProps {
  sim: ActiveSim;
  byId: Map<string, BankQuestion>;
  onChange: (sim: ActiveSim) => void;
  onFinish: (timedOut: boolean) => void;
  onExit: () => void;
}

export function SimulacroExam({ sim, byId, onChange, onFinish, onExit }: ExamProps) {
  const [now, setNow] = useState(Date.now());
  const [confirming, setConfirming] = useState(false);
  const [grid, setGrid] = useState(false);
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, []);
  const remaining = sim.startedAt + sim.durationMs - now;
  const timeUp = remaining <= 0;
  useEffect(() => {
    if (timeUp) onFinish(true);
  }, [timeUp]);

  const q = byId.get(sim.ids[sim.index]!)!;
  const order = resolveOrder(q, sim.orders?.[sim.index]);
  const answered = sim.answers.filter((a) => a !== null).length;
  const isLast = sim.index === sim.ids.length - 1;
  const go = (index: number) => {
    setConfirming(false);
    onChange({ ...sim, index });
    window.scrollTo(0, 0);
  };
  const select = (i: number) =>
    onChange({
      ...sim,
      answers: sim.answers.map((a, j) => (j === sim.index ? i : a)),
      answeredAt: sim.ids.map((_, j) => (j === sim.index ? Date.now() : (sim.answeredAt?.[j] ?? null))),
    });

  return (
    <main class="screen">
      <header class="topbar">
        <button type="button" class="icon-btn" aria-label="Pausar y salir" onClick={onExit}>
          ✕
        </button>
        <span class={`timer ${remaining < 5 * 60_000 ? 'warn' : ''}`} data-testid="timer" role="timer">
          ⏱ {fmt(remaining)}
        </span>
        <button type="button" class="btn small-btn" onClick={() => setGrid(!grid)} aria-expanded={grid}>
          {sim.index + 1}/{sim.ids.length}
        </button>
      </header>
      {grid && (
        <nav class="card grid" aria-label="Ir a la pregunta">
          {sim.ids.map((_, i) => (
            <button
              type="button"
              class={`cell ${sim.answers[i] !== null ? 'done' : ''} ${i === sim.index ? 'current' : ''}`}
              onClick={() => {
                setGrid(false);
                go(i);
              }}
            >
              {i + 1}
            </button>
          ))}
        </nav>
      )}
      <p class="muted small center-text">
        {answered} de {sim.ids.length} respondidas · el tiempo corre aunque salgas
      </p>
      <QuestionCard q={q} order={order} selected={sim.answers[sim.index] ?? null} reveal={false} onSelect={select} />
      {confirming && (
        <section class="card center" data-testid="confirm-finish">
          <p>
            {answered < sim.ids.length
              ? `Te quedan ${sim.ids.length - answered} sin responder. Cuentan como incorrectas.`
              : '¿Terminar y ver el resultado?'}
          </p>
          <div class="row">
            <button type="button" class="btn" onClick={() => setConfirming(false)}>
              Seguir
            </button>
            <button type="button" class="btn primary" onClick={() => onFinish(false)}>
              Terminar
            </button>
          </div>
        </section>
      )}
      <div class="sticky-bottom row">
        <button type="button" class="btn" disabled={sim.index === 0} onClick={() => go(sim.index - 1)}>
          ← Anterior
        </button>
        {isLast ? (
          <button type="button" class="btn primary" onClick={() => setConfirming(true)}>
            Terminar
          </button>
        ) : (
          <button type="button" class="btn primary" onClick={() => go(sim.index + 1)}>
            Siguiente →
          </button>
        )}
      </div>
      {!isLast && (
        <button type="button" class="link-btn" onClick={() => setConfirming(true)}>
          Terminar simulacro
        </button>
      )}
    </main>
  );
}

export interface SimResult {
  ids: string[];
  answers: (number | null)[];
  correct: number;
  total: number;
  mark: number;
  passed: boolean;
  timedOut: boolean;
  usedMs: number;
  /** Option order each question was shown in, so the review letters match. */
  orders?: OptionOrder[];
}

interface ResultProps {
  result: SimResult;
  byId: Map<string, BankQuestion>;
  onHome: () => void;
  onReview: () => void;
}

export function SimulacroResult({ result, byId, onHome, onReview }: ResultProps) {
  const items = result.ids
    .map((id, i) => {
      const q = byId.get(id);
      return q && { q, answer: result.answers[i] ?? null, n: i + 1, order: resolveOrder(q, result.orders?.[i]) };
    })
    .filter((x) => !!x);
  const wrong = items.filter((x) => x.answer !== x.q.answerIndex);
  const right = items.filter((x) => x.answer === x.q.answerIndex);
  return (
    <main class="screen">
      <header class="topbar">
        <h1 class="title-sm">Resultado del simulacro</h1>
      </header>
      <section class={`card center result ${result.passed ? 'ok' : 'ko'}`} data-testid="sim-result">
        <p class="stars">{result.passed ? '🎉' : '📚'}</p>
        <h2 data-testid="sim-verdict">{result.passed ? 'Aprobado' : 'No aprobado'}</h2>
        <p class="big" data-testid="sim-score">
          {result.correct}/{result.total}
        </p>
        <p class="muted">
          Necesitabas {result.mark} correctas · tiempo usado {fmt(result.usedMs)}
          {result.timedOut ? ' · se terminó el tiempo' : ''}
        </p>
        {!SIMULACRO.confirmed && (
          <p class="muted small">
            Formato sin confirmar oficialmente: {SIMULACRO.questions} preguntas, {SIMULACRO.minutes} min, {SIMULACRO.passCorrect} para aprobar.
          </p>
        )}
        <div class="row">
          <button type="button" class="btn" onClick={onHome}>
            Inicio
          </button>
          {wrong.length > 0 && (
            <button type="button" class="btn primary" onClick={onReview}>
              Repasar errores
            </button>
          )}
        </div>
      </section>
      {wrong.length > 0 && <h2 class="section-title">Para repasar ({wrong.length})</h2>}
      {wrong.map(({ q, answer, n, order }) => (
        <section class="card review-item ko" data-qid={q.id}>
          <p class="muted small">Pregunta {n}</p>
          <p class="question-text">{q.question}</p>
          {q.image && <img class="question-image" src={assetUrl(q.image)} alt="Imagen de la pregunta" />}
          <p class="your-answer">Tu respuesta: {answer === null ? 'sin responder' : answerLabel(q, answer, order)}</p>
          <Explanation q={q} order={order} showAnswer />
        </section>
      ))}
      {right.length > 0 && <h2 class="section-title">Correctas ({right.length})</h2>}
      {right.map(({ q, n, order }) => (
        <details class="card review-item ok" data-qid={q.id}>
          <summary>
            {n}. {q.question}
          </summary>
          {q.image && <img class="question-image" src={assetUrl(q.image)} alt="Imagen de la pregunta" />}
          <Explanation q={q} order={order} showAnswer />
        </details>
      ))}
    </main>
  );
}
