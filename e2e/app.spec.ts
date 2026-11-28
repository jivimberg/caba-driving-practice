import { expect, test, type Page } from '@playwright/test';
import { mkdirSync, readFileSync } from 'node:fs';
import type { BankFile } from '../app/src/lib/bank-types';

// Runs against `npm run build:fixture` (dist/ built from app/tests/fixtures/content).
const bank = JSON.parse(readFileSync('dist/data/bank.json', 'utf8')) as BankFile;
const byId = new Map(bank.questions.map((q) => [q.id, q]));
const shots = process.env.SCREENSHOT_DIR ?? 'test-results/screenshots';
mkdirSync(shots, { recursive: true });

const DAY1 = new Date('2026-11-30T10:00:00-03:00');
const DAY2 = new Date('2026-12-01T10:00:00-03:00');
const DAY3 = new Date('2026-12-02T10:00:00-03:00');

async function currentId(page: Page): Promise<string> {
  return (await page.locator('section.question').getAttribute('data-qid'))!;
}

async function answer(page: Page, correct: boolean): Promise<string> {
  const id = await currentId(page);
  const q = byId.get(id)!;
  const index = correct ? q.answerIndex : (q.answerIndex + 1) % q.options.length;
  await page.locator(`.option[data-index="${index}"]`).click();
  return id;
}

/** Answers the rest of a practice/review round correctly; returns the ids seen. */
async function finishRound(page: Page): Promise<string[]> {
  const seen: string[] = [];
  while (!(await page.getByTestId('round-summary').isVisible())) {
    seen.push(await answer(page, true));
    await page.getByRole('button', { name: /Siguiente|Ver resultado/ }).click();
  }
  return seen;
}

test('fixture bank excludes disputed questions', () => {
  expect(bank.fixture).toBe(true);
  expect(bank.questions.map((q) => q.id)).not.toContain('fx-11');
  expect(bank.questions.map((q) => q.id)).not.toContain('fx-12');
  expect(bank.questions).toHaveLength(12);
});

test('works offline after the first load', async ({ page, context }) => {
  await page.goto('/');
  await expect(page.getByRole('button', { name: /Práctica diaria/ })).toBeVisible();
  await page.evaluate(async () => {
    await navigator.serviceWorker.ready;
  });
  await page.reload();
  await page.waitForFunction(() => !!navigator.serviceWorker.controller);
  await expect(page.getByTestId('offline-status')).toHaveText(/Lista para usar sin conexión/);

  await context.setOffline(true);
  await page.reload();
  await expect(page.getByRole('button', { name: /Práctica diaria/ })).toBeVisible();
  for (const img of ['data/images/signs/fx-pare.png', 'data/images/signs/fx-prohibido.png']) {
    expect(await page.evaluate(async (url) => (await fetch(url)).ok, img)).toBe(true);
  }
  await page.getByRole('button', { name: /Práctica diaria/ }).click();
  await answer(page, true);
  await expect(page.getByTestId('feedback')).toContainText('✅');
});

test('practice shows the answer with explanation, verbatim quote, page and origin', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: /Práctica diaria/ }).click();
  const id = await answer(page, true);
  const q = byId.get(id)!;
  const feedback = page.getByTestId('feedback');
  await expect(feedback).toContainText(q.explanation);
  await expect(feedback.locator('.quote')).toContainText(q.source.quote);
  await expect(feedback.locator('.quote footer')).toContainText(`pág. ${q.source.page}`);
  await expect(feedback.locator('.tag')).toHaveText(/Pregunta oficial GCBA|Reportada en el examen|Del manual/);
  await expect(page.locator(`.option[data-index="${q.answerIndex}"]`)).toHaveClass(/correct/);
  await page.getByRole('button', { name: /Siguiente/ }).click();
  const seen = [id, ...(await finishRound(page))];
  expect(seen).toHaveLength(10);
  await expect(page.getByTestId('round-score')).toHaveText('10/10 correctas');
  await expect(page.getByText('PREGUNTA DISPUTADA')).toHaveCount(0);
});

test('missed questions come back until answered right on 3 different days', async ({ page }) => {
  await page.clock.install({ time: DAY1 });
  await page.goto('/');
  await page.getByRole('button', { name: /Práctica diaria/ }).click();
  const missed = await answer(page, false);
  const feedback = page.getByTestId('feedback');
  await expect(feedback).toContainText('Incorrecto');
  await expect(feedback).toContainText('Respuesta correcta:');
  await expect(page.locator('.option.wrong')).toHaveCount(1);
  await page.emulateMedia({ colorScheme: 'dark' });
  await page.screenshot({ path: `${shots}/2-practice-feedback.png`, animations: 'disabled' });
  await page.emulateMedia({ colorScheme: 'light' });
  await page.getByRole('button', { name: /Siguiente/ }).click();
  const rest = await finishRound(page);
  expect(rest.indexOf(missed)).toBe(3);
  await page.getByRole('button', { name: 'Inicio' }).click();

  const review = page.getByTestId('review-btn');
  await expect(review).toContainText('Repasar errores (1)');
  for (const day of [DAY1, DAY2, DAY3]) {
    await page.clock.setSystemTime(day);
    await review.click();
    expect(await finishRound(page)).toEqual([missed]);
    await page.getByRole('button', { name: 'Inicio' }).click();
  }
  await expect(review).toContainText('Repasar errores (0)');
  await expect(review).toBeDisabled();
});

test('simulacro: timer, scoring and pass verdict', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: /Simulacro/ }).click();
  await expect(page.getByTestId('timer')).toHaveText(/⏱ 4[45]:\d\d/);
  const n = bank.questions.length;
  await expect(page.getByRole('button', { name: `1/${n}` })).toBeVisible();
  await page.screenshot({ path: `${shots}/3-simulacro.png`, animations: 'disabled' });
  for (let i = 0; i < n; i++) {
    await answer(page, true);
    await expect(page.getByTestId('feedback')).toHaveCount(0);
    if (i < n - 1) await page.getByRole('button', { name: 'Siguiente →' }).click();
  }
  await page.locator('.sticky-bottom').getByRole('button', { name: 'Terminar' }).click();
  await page.getByTestId('confirm-finish').getByRole('button', { name: 'Terminar' }).click();
  await expect(page.getByTestId('sim-verdict')).toHaveText('Aprobado');
  await expect(page.getByTestId('sim-score')).toHaveText(`${n}/${n}`);
  await page.screenshot({ path: `${shots}/4-simulacro-result.png`, animations: 'disabled' });
  await page.getByRole('button', { name: 'Inicio' }).click();
  await expect(page.getByText('Simulacros: 100% promedio')).toBeVisible();
  await page.screenshot({ path: `${shots}/1-home.png`, animations: 'disabled' });
});

test('image questions and image-only options render and are tappable', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: 'Practicar Señales' }).click();
  const seen = new Set<string>();
  while (!(await page.getByTestId('round-summary').isVisible())) {
    const id = await currentId(page);
    seen.add(id);
    const q = byId.get(id)!;
    const imgs = page.locator('section.question img');
    await expect(imgs).toHaveCount((q.image ? 1 : 0) + (q.optionImages?.filter(Boolean).length ?? 0));
    for (const img of await imgs.all()) await expect.poll(() => img.evaluate((el) => (el as HTMLImageElement).naturalWidth)).toBeGreaterThan(0);
    if (q.optionImages) {
      await page.getByRole('radio', { name: 'Opción A' }).click();
      await expect(page.getByTestId('feedback')).toContainText('✅');
      await page.emulateMedia({ colorScheme: 'dark' });
      await page.screenshot({ path: `${shots}/5-image-options-dark.png`, animations: 'disabled' });
      await page.emulateMedia({ colorScheme: 'light' });
    } else {
      await answer(page, true);
    }
    await page.getByRole('button', { name: /Siguiente|Ver resultado/ }).click();
  }
  expect([...seen].sort()).toEqual(bank.questions.filter((q) => q.topic === 'senales').map((q) => q.id).sort());
});

test('simulacro: time runs out and unanswered questions count as wrong', async ({ page }) => {
  await page.clock.install({ time: DAY1 });
  await page.goto('/');
  await page.getByRole('button', { name: /Simulacro/ }).click();
  await answer(page, true);
  await page.getByRole('button', { name: 'Siguiente →' }).click();
  await answer(page, false);
  await page.clock.fastForward('44:00');
  await expect(page.getByTestId('timer')).toHaveText(/⏱ 0[01]:\d\d/);
  await expect(page.getByTestId('timer')).toHaveClass(/warn/);
  await page.clock.fastForward('01:05');
  await expect(page.getByTestId('sim-verdict')).toHaveText('No aprobado');
  await expect(page.getByTestId('sim-score')).toHaveText(`1/${bank.questions.length}`);
  await expect(page.getByTestId('sim-result')).toContainText('se terminó el tiempo');
  await expect(page.locator('.review-item.ko')).toHaveCount(bank.questions.length - 1);
});

test('simulacro survives closing the app', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: /Simulacro/ }).click();
  const id = await answer(page, true);
  await page.reload();
  await page.getByRole('button', { name: /Continuar simulacro/ }).click();
  expect(await currentId(page)).toBe(id);
  await expect(page.locator(`.option[data-index="${byId.get(id)!.answerIndex}"]`)).toHaveClass(/selected/);
});
