import { useState } from 'preact/hooks';
import { EXAM_DATE, SIMULACRO } from '../config';
import type { BankFile } from '../lib/bank-types';
import { emptyProgress, exportProgress, importProgress, type Progress } from '../lib/progress';

interface Props {
  bank: BankFile;
  progress: Progress;
  offlineReady: boolean;
  onChange: (p: Progress) => void;
  onBack: () => void;
}

export function Settings({ bank, progress, offlineReady, onChange, onBack }: Props) {
  const [msg, setMsg] = useState<string | null>(null);
  const [confirmReset, setConfirmReset] = useState(false);

  async function doExport() {
    const name = `examen-caba-progreso-${new Date().toISOString().slice(0, 10)}.json`;
    const file = new File([exportProgress(progress, Date.now())], name, { type: 'application/json' });
    if (navigator.canShare?.({ files: [file] })) {
      try {
        await navigator.share({ files: [file], title: 'Progreso Examen CABA' });
        return;
      } catch (e) {
        if ((e as Error).name === 'AbortError') return;
      }
    }
    const url = URL.createObjectURL(file);
    const a = document.createElement('a');
    a.href = url;
    a.download = name;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  async function doImport(e: Event) {
    const input = e.currentTarget as HTMLInputElement;
    const file = input.files?.[0];
    input.value = '';
    if (!file) return;
    try {
      const p = importProgress(await file.text());
      onChange(p);
      setMsg(`✓ Progreso importado (${Object.keys(p.questions).length} preguntas con historial).`);
    } catch (err) {
      setMsg(`No se pudo importar: ${(err as Error).message}`);
    }
  }

  return (
    <main class="screen">
      <header class="topbar">
        <button type="button" class="icon-btn" aria-label="Volver" onClick={onBack}>
          ←
        </button>
        <h1 class="title-sm">Ajustes</h1>
        <span />
      </header>

      <section class="card">
        <label class="field">
          <span>Meta diaria (preguntas)</span>
          <input
            type="number"
            inputMode="numeric"
            min={1}
            max={500}
            value={progress.dailyGoal}
            data-testid="daily-goal"
            onChange={(e) => {
              const n = Math.round(Number((e.currentTarget as HTMLInputElement).value));
              if (n >= 1 && n <= 500) onChange({ ...progress, dailyGoal: n });
            }}
          />
        </label>
      </section>

      <section class="card">
        <h2>Tu progreso</h2>
        <p class="muted small">Se guarda solo en este teléfono. Exportalo para tener una copia o pasarlo a otro dispositivo.</p>
        <div class="stack">
          <button type="button" class="btn" onClick={doExport}>
            ⬇️ Exportar progreso
          </button>
          <label class="btn file-btn">
            ⬆️ Importar progreso
            <input type="file" accept="application/json,.json" onChange={doImport} />
          </label>
          {confirmReset ? (
            <div class="row">
              <button type="button" class="btn" onClick={() => setConfirmReset(false)}>
                Cancelar
              </button>
              <button
                type="button"
                class="btn danger"
                onClick={() => {
                  onChange({ ...emptyProgress(), dailyGoal: progress.dailyGoal });
                  setConfirmReset(false);
                  setMsg('Progreso reiniciado.');
                }}
              >
                Sí, borrar todo
              </button>
            </div>
          ) : (
            <button type="button" class="btn danger-outline" onClick={() => setConfirmReset(true)}>
              🗑 Reiniciar progreso
            </button>
          )}
        </div>
        {msg && <p class="small" role="status">{msg}</p>}
      </section>

      <section class="card small">
        <h2>Sobre las preguntas</h2>
        <p>
          {bank.questions.length} preguntas verificadas (versión {bank.version}). Cada pregunta se incluye solo si la respuesta coincide en la clave y en dos
          validaciones independientes, y la cita aparece textual en el material oficial.
        </p>
        <p>
          Examen: {EXAM_DATE.split('-').reverse().join('/')}. Simulacro: {SIMULACRO.questions} preguntas, {SIMULACRO.minutes} min, {SIMULACRO.passCorrect}{' '}
          correctas para aprobar{SIMULACRO.confirmed ? '' : ' (sin confirmar oficialmente)'}.
        </p>
        <p>{offlineReady ? '✓ Lista para usar sin conexión.' : 'Todavía preparando el uso sin conexión.'}</p>
      </section>
    </main>
  );
}
