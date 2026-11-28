import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import { useRegisterSW } from 'virtual:pwa-register/preact';
import { SIMULACRO } from './config';
import type { BankFile, BankQuestion } from './lib/bank-types';
import { answerFingerprint, reconcileProgress, recordAnswer, recordSimulacro, type Progress } from './lib/progress';
import { buildSimulacro, passMark } from './lib/selection';
import { displayOrder, resolveOrder } from './lib/shuffle';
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
  const fingerprints = useMemo(() => new Map(bank?.questions.map((q) => [q.id, answerFingerprint(q)]) ?? []), [bank]);

  useEffect(() => {
    if (!bank) return;
    const reconciled = reconcileProgress(progressRef.current, fingerprints);
    if (reconciled !== progressRef.current) setProgress(reconciled);
    // Drop questions that left the bank, and close a simulacro whose time ran out while the app was closed.
    if (!sim) return;
    const keep = sim.ids.map((_, i) => i).filter((i) => byId.has(sim.ids[i]!));
    if (keep.length === 0) setSim(null);
    else if (keep.length !== sim.ids.length) {
      setSim({
        ...sim,
        ids: keep.map((i) => sim.ids[i]!),
        answers: keep.map((i) => sim.answers[i] ?? null),
        answeredAt: keep.map((i) => sim.answeredAt?.[i] ?? null),
        orders: keep.map((i) => resolveOrder(byId.get(sim.ids[i]!)!, sim.orders?.[i])),
        index: 0,
      });
    } else if (Date.now() >= sim.startedAt + sim.durationMs) finishSim(true);
  }, [bank]);

  const answer = (id: string, correct: boolean) => setProgress(recordAnswer(progressRef.current, id, correct, Date.now(), fingerprints.get(id)));

  function startSim() {
    if (!sim) {
      const picked = buildSimulacro(ids, Math.random);
      setSim({
        ids: picked,
        answers: picked.map(() => null),
        answeredAt: picked.map(() => null),
        orders: picked.map((id) => displayOrder(byId.get(id)!, Math.random)),
        index: 0,
        startedAt: Date.now(),
        durationMs: SIMULACRO.minutes * 60_000,
      });
    }
    setScreen({ name: 'sim' });
  }

  function finishSim(timedOut: boolean) {
    if (!sim) return;
    const now = Date.now();
    const end = sim.startedAt + sim.durationMs;
    let correct = 0;
    let p = progressRef.current;
    // Credit each answer on the day it was given, in the order it was given.
    const answered = sim.ids
      .map((id, i) => ({ id, q: byId.get(id), a: sim.answers[i], at: Math.min(sim.answeredAt?.[i] ?? Math.min(now, end), end) }))
      .filter((x) => x.q && x.a !== null && x.a !== undefined)
      .sort((x, y) => x.at - y.at);
    for (const { id, q, a, at } of answered) {
      const ok = a === q!.answerIndex;
      if (ok) correct++;
      p = recordAnswer(p, id, ok, at, fingerprints.get(id));
    }
    const total = sim.ids.length;
    const mark = passMark(total);
    const passed = correct >= mark;
    setProgress(recordSimulacro(p, { at: Math.min(now, end), correct, total, passed }));
    setSim(null);
    setScreen({
      name: 'simResult',
      result: {
        ids: sim.ids,
        answers: sim.answers,
        orders: sim.orders,
        correct,
        total,
        mark,
        passed,
        timedOut,
        usedMs: Math.min(now - sim.startedAt, sim.durationMs),
      },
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
