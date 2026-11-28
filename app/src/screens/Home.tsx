import { EXAM_DATE, PRACTICE_ROUND_SIZE, SIMULACRO } from '../config';
import type { BankFile } from '../lib/bank-types';
import { dayKey } from '../lib/dates';
import type { Progress } from '../lib/progress';
import { pendingMistakes } from '../lib/selection';
import { dayStreak, daysUntilExam, masteredCount, readiness, topicStats } from '../lib/stats';
import type { ActiveSim } from '../lib/storage';
import { Bar, Ring } from '../components/ui';

interface Props {
  bank: BankFile;
  ids: string[];
  progress: Progress;
  sim: ActiveSim | null;
  offlineReady: boolean;
  onPractice: (topic?: string) => void;
  onReview: () => void;
  onSimulacro: () => void;
  onSettings: () => void;
}

const examLabel = new Date(`${EXAM_DATE}T12:00:00`).toLocaleDateString('es-AR', { weekday: 'long', day: 'numeric', month: 'long' });

export function Home({ bank, ids, progress, sim, offlineReady, onPractice, onReview, onSimulacro, onSettings }: Props) {
  const today = dayKey(Date.now());
  const left = daysUntilExam(today);
  const ready = readiness(ids, progress);
  const streak = dayStreak(progress, today);
  const answeredToday = progress.days[today]?.answered ?? 0;
  const goal = progress.dailyGoal;
  const mistakes = pendingMistakes(ids, progress);
  const mastered = masteredCount(ids, progress);
  const topics = topicStats(bank.questions, bank.topics, progress);
  const simLeft = sim ? Math.max(0, sim.startedAt + sim.durationMs - Date.now()) : 0;

  return (
    <main class="screen home">
      <header class="topbar">
        <h1>Examen CABA 🚗</h1>
        <button type="button" class="icon-btn" aria-label="Ajustes" onClick={onSettings}>
          ⚙️
        </button>
      </header>

      <section class="card countdown">
        {left > 0 ? (
          <>
            <strong class="big">
              Faltan {left} {left === 1 ? 'día' : 'días'}
            </strong>
            <span class="muted">para el examen ({examLabel})</span>
          </>
        ) : left === 0 ? (
          <strong class="big">¡Hoy es el examen! Éxitos 🍀</strong>
        ) : (
          <span class="muted">Examen: {examLabel}</span>
        )}
      </section>

      <section class="card stats">
        <div class="stat-ready">
          <Ring value={ready.value} label="Preparación" />
          <div>
            <div class="stat-title">Preparación</div>
            <div class="stat-label" data-testid="readiness-label">{ready.label}</div>
            <div class="muted small">{ready.simAvg === null ? 'Hacé un simulacro para completarla' : `Simulacros: ${Math.round(ready.simAvg * 100)}% promedio`}</div>
          </div>
        </div>
        <div class="stat-row">
          <div class="stat">
            <span class="stat-num" data-testid="streak">🔥 {streak.days}</span>
            <span class="muted small">{streak.days === 1 ? 'día de racha' : 'días de racha'}</span>
          </div>
          <div class="stat">
            <span class="stat-num">🏆 {mastered}</span>
            <span class="muted small">de {ids.length} dominadas</span>
          </div>
        </div>
        <div class="goal">
          <div class="goal-head">
            <span>Meta de hoy</span>
            <span data-testid="goal">
              {Math.min(answeredToday, goal)}/{goal} {answeredToday >= goal ? '✅' : ''}
            </span>
          </div>
          <Bar value={answeredToday / goal} />
        </div>
      </section>

      <div class="actions">
        <button type="button" class="btn primary big-btn" onClick={() => onPractice()}>
          <span>▶ Práctica diaria</span>
          <small>Ronda de {PRACTICE_ROUND_SIZE} · prioriza tus errores</small>
        </button>
        <button type="button" class="btn big-btn" onClick={onSimulacro}>
          {sim ? (
            <>
              <span>⏱ Continuar simulacro</span>
              <small>
                {sim.answers.filter((a) => a !== null).length}/{sim.ids.length} respondidas · quedan {Math.ceil(simLeft / 60000)} min
              </small>
            </>
          ) : (
            <>
              <span>⏱ Simulacro</span>
              <small>
                {SIMULACRO.questions} preguntas · {SIMULACRO.minutes} min · aprobás con {SIMULACRO.passCorrect}
                {SIMULACRO.confirmed ? '' : '*'}
              </small>
            </>
          )}
        </button>
        <button type="button" class="btn big-btn" onClick={onReview} disabled={mistakes === 0} data-testid="review-btn">
          <span>🔁 Repasar errores ({mistakes})</span>
          <small>{mistakes ? 'Vuelven hasta que las aciertes 3 días distintos' : 'No tenés errores pendientes 🎉'}</small>
        </button>
      </div>

      <section class="card topics">
        <h2>Dominio por tema</h2>
        <p class="muted small">Una pregunta queda dominada con 3 aciertos seguidos en días distintos.</p>
        {topics.map((t) => (
          <button type="button" class="topic" onClick={() => onPractice(t.id)} aria-label={`Practicar ${t.name}`}>
            <div class="topic-head">
              <span>{t.name}</span>
              <span class="muted small">
                {Math.round(t.score * 100)}% · {t.mastered}/{t.total}
              </span>
            </div>
            <Bar value={t.score} />
          </button>
        ))}
      </section>

      <footer class="foot muted small">
        {!SIMULACRO.confirmed && (
          <p>
            * Formato del simulacro sin confirmar oficialmente ({SIMULACRO.questions} preguntas, {SIMULACRO.minutes} min, {SIMULACRO.passCorrect}{' '}
            correctas para aprobar).
          </p>
        )}
        <p data-testid="offline-status">{offlineReady ? '✓ Lista para usar sin conexión' : 'Preparando uso sin conexión…'}</p>
      </footer>
    </main>
  );
}
