import type { BankFile } from './bank-types';
import { emptyProgress, sanitizeProgress, type Progress } from './progress';

const PROGRESS_KEY = 'caba-practice:progress:v1';
const SIM_KEY = 'caba-practice:simulacro:v1';

export async function loadBank(): Promise<BankFile> {
  const res = await fetch(`${import.meta.env.BASE_URL}data/bank.json`);
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const bank = (await res.json()) as BankFile;
  if (bank.producer !== 'scripts/verify' || !Array.isArray(bank.questions)) throw new Error('banco inválido');
  return bank;
}

export const assetUrl = (path: string) => `${import.meta.env.BASE_URL}${path}`;

export function loadProgress(): Progress {
  try {
    const raw = localStorage.getItem(PROGRESS_KEY);
    return raw ? sanitizeProgress(JSON.parse(raw)) : emptyProgress();
  } catch {
    return emptyProgress();
  }
}

export function saveProgress(p: Progress): void {
  try {
    localStorage.setItem(PROGRESS_KEY, JSON.stringify(p));
  } catch {
    // Storage full or disabled: keep working in memory.
  }
}

export interface ActiveSim {
  ids: string[];
  answers: (number | null)[];
  /** When each answer was last chosen, so it is credited to the right day. */
  answeredAt?: (number | null)[];
  /** Display order of each question's options, fixed for the whole simulacro. */
  orders?: number[][];
  index: number;
  startedAt: number;
  durationMs: number;
}

export function loadSim(): ActiveSim | null {
  try {
    const s = JSON.parse(localStorage.getItem(SIM_KEY) ?? 'null') as ActiveSim | null;
    if (!s || !Array.isArray(s.ids) || !Array.isArray(s.answers) || s.ids.length !== s.answers.length) return null;
    return s;
  } catch {
    return null;
  }
}

export function saveSim(s: ActiveSim | null): void {
  try {
    if (s) localStorage.setItem(SIM_KEY, JSON.stringify(s));
    else localStorage.removeItem(SIM_KEY);
  } catch {
    // ignore
  }
}
