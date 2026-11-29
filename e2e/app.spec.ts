import { expect, test, type Page } from '@playwright/test';
import { mkdirSync, readFileSync } from 'node:fs';
import type { BankFile } from '../app/src/lib/bank-types';
import { canShuffle } from '../app/src/lib/shuffle';
import { pageLabel } from '../app/src/lib/pages';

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

/** Original option indices in the order they are displayed. */
async function shownOrder(page: Page): Promise<number[]> {
  return page.locator('section.question .option').evaluateAll((els) => els.map((e) => Number((e as HTMLElement).dataset.index)));
}

const LETTERS = ['A', 'B', 'C'];
const identity = (n: number) => Array.from({ length: n }, (_, i) => i);

/** Deterministic Math.random; each page load continues with a new seed so reloads don't replay the same draws. */
async function seedRandom(page: Page, seed: number) {
  await page.addInitScript((initial) => {
    let s = initial;
    try {
      s = Number(sessionStorage.getItem('e2e-seed') ?? initial);
      sessionStorage.setItem('e2e-seed', String(s + 1));
    } catch {
      // about:blank has no storage
    }
    Math.random = () => {
      s = (s + 0x6d2b79f5) | 0;
      let t = Math.imul(s ^ (s >>> 15), 1 | s);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }, seed);
}

test('fixture bank excludes disputed and low-confidence questions', () => {
  expect(bank.fixture).toBe(true);
  expect(bank.questions.map((q) => q.id)).not.toContain('fx-11');
  expect(bank.questions.map((q) => q.id)).not.toContain('fx-12');
  expect(bank.questions.map((q) => q.id)).not.toContain('fx-16');
  expect(bank.questions).toHaveLength(13);
  // Display labels: printed manual numbers (PDF page − 1), guía and the unnumbered cover fall back to the PDF page.
  expect(pageLabel(byId.get('fx-02')!.source)).toBe('pág. 1');
  expect(pageLabel(byId.get('fx-01')!.source)).toBe('pág. 1 del PDF');
  expect(pageLabel(byId.get('fx-09')!.source)).toBe('pág. 1 del PDF');
});

test('options are shuffled per presentation; grading and feedback follow the displayed order', async ({ page }) => {
  await seedRandom(page, 11);
  await page.goto('/');
  await page.getByRole('button', { name: /Práctica diaria/ }).click();
  let shuffledSeen = 0;
  let checkedWrong = false;
  while (!(await page.getByTestId('round-summary').isVisible())) {
    const id = await currentId(page);
    const q = byId.get(id)!;
    const order = await shownOrder(page);
    expect([...order].sort()).toEqual(identity(q.options.length));
    await expect(page.locator('section.question .option .letter')).toHaveText(LETTERS.slice(0, q.options.length));
    if (!canShuffle(q)) expect(order, `${id} must keep its order`).toEqual(identity(q.options.length));
    else if (order.join() !== identity(q.options.length).join()) shuffledSeen++;

    const pos = order.indexOf(q.answerIndex);
    if (!checkedWrong && canShuffle(q) && pos !== q.answerIndex) {
      const wrong = order.find((i) => i !== q.answerIndex)!;
      await page.locator(`.option[data-index="${wrong}"]`).click();
      const feedback = page.getByTestId('feedback');
      await expect(feedback).toContainText('Incorrecto');
      await expect(feedback).toContainText(`Respuesta correcta: ${LETTERS[pos]}) ${q.options[q.answerIndex]}`);
      await expect(page.locator('.option.correct')).toHaveAttribute('data-index', String(q.answerIndex));
      await expect(page.locator('.option.wrong')).toHaveAttribute('data-index', String(wrong));
      checkedWrong = true;
    } else {
      await page.locator(`.option[data-index="${q.answerIndex}"]`).click();
      await expect(page.getByTestId('feedback')).toContainText('✅');
    }
    await page.getByRole('button', { name: /Siguiente|Ver resultado/ }).click();
  }
  expect(checkedWrong).toBe(true);
  expect(shuffledSeen).toBeGreaterThan(1);
  await expect(page.getByTestId('round-score')).toHaveText(/^\d+\/\d+ correctas$/);
});

test('positional, true/false and image-only options keep their order', async ({ page }) => {
  await seedRandom(page, 5);
  await page.goto('/');
  for (const topic of ['Documentación', 'Señales']) {
    await page.getByRole('button', { name: `Practicar ${topic}` }).click();
    while (!(await page.getByTestId('round-summary').isVisible())) {
      const q = byId.get(await currentId(page))!;
      if (!canShuffle(q)) expect(await shownOrder(page), q.id).toEqual(identity(q.options.length));
      await answer(page, true);
      await page.getByRole('button', { name: /Siguiente|Ver resultado/ }).click();
    }
    await page.getByRole('button', { name: 'Inicio' }).click();
  }
  const fixed = bank.questions.filter((q) => q.topic === 'documentacion' || q.topic === 'senales').filter((q) => !canShuffle(q)).map((q) => q.id);
  expect(fixed.sort()).toEqual(['fx-07', 'fx-10', 'fx-15']);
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
  await expect(feedback.locator('.quote footer')).toContainText(pageLabel(q.source));
  expect(pageLabel(q.source)).toMatch(q.source.doc === 'manual' && q.source.page > 1 ? /^págs?\. \d+(-\d+)?$/ : / del PDF$/);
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

test('simulacro keeps each question’s option order across reloads and in the results', async ({ page }) => {
  await seedRandom(page, 3);
  await page.goto('/');
  await page.getByRole('button', { name: /Simulacro/ }).click();
  // Move to the first question whose options are displayed out of their original order.
  let q = byId.get(await currentId(page))!;
  let order = await shownOrder(page);
  for (let n = 1; order.join() === identity(q.options.length).join(); n++) {
    expect(n).toBeLessThan(bank.questions.length);
    await page.getByRole('button', { name: 'Siguiente →' }).click();
    q = byId.get(await currentId(page))!;
    order = await shownOrder(page);
  }
  expect(canShuffle(q)).toBe(true);
  const wrong = order.find((i) => i !== q.answerIndex)!;
  await page.locator(`.option[data-index="${wrong}"]`).click();

  await page.reload();
  await page.getByRole('button', { name: /Continuar simulacro/ }).click();
  expect(await currentId(page)).toBe(q.id);
  expect(await shownOrder(page)).toEqual(order);
  await expect(page.locator(`.option[data-index="${wrong}"]`)).toHaveClass(/selected/);

  await page.getByRole('button', { name: 'Terminar simulacro' }).click();
  await page.getByTestId('confirm-finish').getByRole('button', { name: 'Terminar' }).click();
  const item = page.locator(`.review-item.ko[data-qid="${q.id}"]`);
  await expect(item.locator('.your-answer')).toHaveText(`Tu respuesta: ${LETTERS[order.indexOf(wrong)]}) ${q.options[wrong]}`);
  await expect(item).toContainText(`Respuesta correcta: ${LETTERS[order.indexOf(q.answerIndex)]}) ${q.options[q.answerIndex]}`);
});
