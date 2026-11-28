import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import { useRegisterSW } from 'virtual:pwa-register/preact';
import { SIMULACRO } from './config';
import type { BankFile, BankQuestion } from './lib/bank-types';
import { recordAnswer, recordSimulacro, type Progress } from './lib/progress';
import { buildSimulacro, passMark } from './lib/selection';
import { loadBank, loadProgress, loadSim, saveProgress, saveSim, type ActiveSim } from './lib/storage';
import { Home } from './screens/Home';
import { Quiz } from './screens/Quiz';
import { Settings } from './screens/Settings';
import { SimulacroExam, SimulacroResult, type SimResult } from './screens/Simulacro';

type Screen =
  | { name: 'home' }
  | { name: 'quiz'; mode: 'practice' | 'review'; topic: string | null; key: number }
  | { name: 'sim' }
  | { name: 'simResult'; result: SimResult }
  | { name: 'settings' };

export function App() {
  const [bank, setBank] = useState<BankFile | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [progress, setProgressState] = useState<Progress>(loadProgress);
  const [sim, setSimState] = useState<ActiveSim | null>(loadSim);
  const [screen, setScreen] = useState<Screen>({ name: 'home' });
  const {
    offlineReady: [offlineReady],
    needRefresh: [needRefresh],
    updateServiceWorker,
  } = useRegisterSW({ immediate: true });
  const swControlled = typeof navigator !== 'undefined' && !!navigator.serviceWorker?.controller;

  // Saved synchronously so an answer survives the app being closed right after tapping.
  const progressRef = useRef(progress);
  const setProgress = (p: Progress) => {
    progressRef.current = p;
    saveProgress(p);
    setProgressState(p);
  };
  const setSim = (s: ActiveSim | null) => {
    saveSim(s);
    setSimState(s);
  };

  useEffect(() => {
    loadBank().then(setBank, (e: Error) => setError(e.message));
  }, []);

  const byId = useMemo(() => new Map<string, BankQuestion>(bank?.questions.map((q) => [q.id, q]) ?? []), [bank]);
  const ids = useMemo(() => bank?.questions.map((q) => q.id) ?? [], [bank]);

  // Drop questions that left the bank, and close a simulacro whose time ran out while the app was closed.
  useEffect(() => {
    if (!bank || !sim) return;
    const keep = sim.ids.map((id, i) => [id, sim.answers[i] ?? null] as const).filter(([id]) => byId.has(id));
    if (keep.length === 0) setSim(null);
    else if (keep.length !== sim.ids.length) setSim({ ...sim, ids: keep.map(([id]) => id), answers: keep.map(([, a]) => a), index: 0 });
    else if (Date.now() >= sim.startedAt + sim.durationMs) finishSim(true);
  }, [bank]);

  const answer = (id: string, correct: boolean) => setProgress(recordAnswer(progressRef.current, id, correct, Date.now()));

  function startSim() {
    if (!sim) {
      const picked = buildSimulacro(ids, Math.random);
      setSim({ ids: picked, answers: picked.map(() => null), index: 0, startedAt: Date.now(), durationMs: SIMULACRO.minutes * 60_000 });
    }
    setScreen({ name: 'sim' });
  }

  function finishSim(timedOut: boolean) {
    if (!sim) return;
    const now = Date.now();
    let correct = 0;
    let p = progressRef.current;
    sim.ids.forEach((id, i) => {
      const q = byId.get(id);
      const a = sim.answers[i];
      if (!q || a === null || a === undefined) return;
      const ok = a === q.answerIndex;
      if (ok) correct++;
      p = recordAnswer(p, id, ok, now);
    });
    const total = sim.ids.length;
    const mark = passMark(total);
    const passed = correct >= mark;
    setProgress(recordSimulacro(p, { at: now, correct, total, passed }));
    setSim(null);
    setScreen({
      name: 'simResult',
      result: { ids: sim.ids, answers: sim.answers, correct, total, mark, passed, timedOut, usedMs: Math.min(now - sim.startedAt, sim.durationMs) },
    });
  }

  if (error) {
    return (
      <main class="screen">
        <section class="card center">
          <p class="big">😕</p>
          <p>No se pudo cargar el banco de preguntas ({error}).</p>
          <p class="muted small">Abrí la app una vez con conexión para dejarla lista sin conexión.</p>
          <button type="button" class="btn primary" onClick={() => location.reload()}>
            Reintentar
          </button>
        </section>
      </main>
    );
  }
  if (!bank) return <main class="screen center-text muted">Cargando…</main>;

  const goHome = () => setScreen({ name: 'home' });
  const practice = (mode: 'practice' | 'review', topic: string | null = null) => setScreen({ name: 'quiz', mode, topic, key: Date.now() });
  let body;
  if (screen.name === 'quiz') {
    const topic = screen.topic ? (bank.topics.find((t) => t.id === screen.topic) ?? { id: screen.topic, name: screen.topic }) : null;
    body = (
      <Quiz
        key={screen.key}
        mode={screen.mode}
        topic={topic}
        questions={bank.questions}
        byId={byId}
        progress={progress}
        onAnswer={answer}
        onExit={goHome}
      />
    );
  } else if (screen.name === 'sim' && sim) {
    body = <SimulacroExam sim={sim} byId={byId} onChange={setSim} onFinish={finishSim} onExit={goHome} />;
  } else if (screen.name === 'simResult') {
    body = <SimulacroResult result={screen.result} byId={byId} onHome={goHome} onReview={() => practice('review')} />;
  } else if (screen.name === 'settings') {
    body = <Settings bank={bank} progress={progress} offlineReady={offlineReady || swControlled} onChange={setProgress} onBack={goHome} />;
  } else {
    body = (
      <Home
        bank={bank}
        ids={ids}
        progress={progress}
        sim={sim}
        offlineReady={offlineReady || swControlled}
        onPractice={(topic) => practice('practice', topic ?? null)}
        onReview={() => practice('review')}
        onSimulacro={startSim}
        onSettings={() => setScreen({ name: 'settings' })}
      />
    );
  }

  return (
    <>
      {bank.fixture && <div class="banner warn">Datos de prueba: no usar para estudiar</div>}
      {needRefresh && (
        <div class="banner">
          Hay una versión nueva con preguntas actualizadas.
          <button type="button" class="btn small-btn" onClick={() => updateServiceWorker(true)}>
            Actualizar
          </button>
        </div>
      )}
      {body}
    </>
  );
}
