import { describe, expect, it } from 'vitest';
import {
  countStaleEntries,
  indexPages,
  leadingPageNumber,
  matchQuote,
  normalizeForMatch,
  normalizeImagePath,
  renderReport,
  verify,
  type PagesByDoc,
  type VerifyInputs,
} from './verify-lib.ts';

const P12 = 'Ante una señal de PARE el conductor debe detenerse por completo antes de la línea de frenado.';
const P13 = 'La velocidad máxima en avenidas es de 60 km/h salvo que se indique otra cosa.';
const P14 = 'En calles la velocidad máxima es de 40 km/h. Los peatones tienen prioridad en la senda peatonal.';

function pages(): PagesByDoc {
  return {
    manual: indexPages(
      [
        { page: 12, text: P12, ocr: false },
        { page: 13, text: P13, ocr: false },
        { page: 14, text: P14, ocr: true },
      ],
      'manual',
    ),
    guia: indexPages([{ page: 3, text: 'El casco es obligatorio para conductor y acompañante.', ocr: false }], 'guia'),
  };
}

const src = (quote: string, page = 13, doc = 'manual') => ({ doc, page, quote });

function inputs(overrides: Partial<VerifyInputs> = {}): VerifyInputs {
  const question = { id: 'q1', topic: 'vel', question: '¿Velocidad máxima en avenidas?', options: ['40 km/h', '60 km/h', '80 km/h'], image: null, origin: 'official', official_id: 12 };
  const key = { id: 'q1', answer_index: 1, explanation: 'En avenidas el máximo es 60.', source: src('velocidad máxima en avenidas es de 60 km/h'), trap: false };
  const v = (name: string) => ({ id: 'q1', answer_index: 1, source: src('La velocidad máxima en avenidas'), confidence: 'high', notes: name });
  return {
    questions: [question],
    keys: [key],
    validators: { claude: [v('c')], gpt: [v('g')] },
    topics: [{ id: 'vel', name: 'Velocidad' }],
    pages: pages(),
    imageExists: () => true,
    ...overrides,
  };
}

const run = (i: VerifyInputs) => verify(i, { version: 'test', fixture: true });

describe('normalizeForMatch', () => {
  it('collapses whitespace and unifies quote styles', () => {
    expect(normalizeForMatch('  “Ceda\u00A0el\n\tpaso”  ‘ya’ ')).toBe('"Ceda el paso" \'ya\'');
  });
  it('preserves accents and case', () => {
    expect(normalizeForMatch('Señal ÁREA')).toBe('Señal ÁREA');
    expect(normalizeForMatch('senal')).not.toBe(normalizeForMatch('señal'));
  });
  it('treats composed and decomposed accents as the same text', () => {
    expect(normalizeForMatch('se\u0301nal')).toBe(normalizeForMatch('sénal'));
  });
});

describe('matchQuote', () => {
  it('matches a verbatim quote on the cited page', () => {
    const m = matchQuote(pages(), src('velocidad   máxima en\navenidas'), 'key');
    expect(m).toMatchObject({ ok: true, page: 13, pageEnd: null, drift: null, ocr: false });
  });
  it('accepts curly quotes in the citation when the page uses straight quotes', () => {
    const p = { manual: indexPages([{ page: 1, text: 'La señal "PARE" obliga a detenerse.', ocr: false }], 'm') };
    expect(matchQuote(p, src('señal “PARE” obliga', 1), 'key').ok).toBe(true);
  });
  it('rejects a quote that differs only in accents', () => {
    const m = matchQuote(pages(), src('velocidad maxima en avenidas'), 'key');
    expect(m).toMatchObject({ ok: false });
  });
  it('rejects paraphrases', () => {
    expect(matchQuote(pages(), src('la velocidad máxima en las avenidas'), 'key').ok).toBe(false);
  });
  it('allows ±1 page drift and records it', () => {
    const m = matchQuote(pages(), src('Los peatones tienen prioridad', 13), 'gpt');
    expect(m).toMatchObject({ ok: true, page: 14, drift: 'gpt: cited manual p.13, quote found on p.14', ocr: true });
  });
  it('matches a quote that crosses the page boundary', () => {
    const m = matchQuote(pages(), src('línea de frenado. La velocidad máxima', 12), 'key');
    expect(m).toMatchObject({ ok: true, page: 12, pageEnd: 13 });
  });
  it('does not look further than ±1 page', () => {
    expect(matchQuote(pages(), src('Los peatones tienen prioridad', 12), 'key').ok).toBe(false);
  });
  it('rejects quotes that are too short to be meaningful', () => {
    expect(matchQuote(pages(), src('60 km/h'), 'key')).toMatchObject({ ok: false });
  });
  it('rejects unknown documents and pages', () => {
    expect(matchQuote(pages(), src('velocidad máxima en avenidas', 13, 'ley'), 'key').ok).toBe(false);
    expect(matchQuote(pages(), src('velocidad máxima en avenidas', 99), 'key').ok).toBe(false);
  });
});

describe('verify', () => {
  it('approves a question when key, claude and gpt agree with verbatim quotes', () => {
    const r = run(inputs());
    expect(r.evaluations[0]).toMatchObject({ id: 'q1', approved: true, reasons: [], extraCheck: [] });
    expect(r.bank.questions).toHaveLength(1);
    expect(r.bank.questions[0]).toMatchObject({ answerIndex: 1, officialId: '12', source: { doc: 'manual', page: 13 } });
  });

  it('disputes when a validator disagrees on the answer', () => {
    const i = inputs();
    (i.validators.gpt as { answer_index: number }[])[0]!.answer_index = 2;
    const r = run(i);
    expect(r.bank.questions).toHaveLength(0);
    expect(r.evaluations[0]!.reasons).toContain('answers disagree (key=1, claude=1, gpt=2)');
  });

  it('disputes when a validator file or entry is missing', () => {
    expect(run(inputs({ validators: { claude: null, gpt: [] } })).evaluations[0]!.reasons).toEqual([
      'claude validation is missing',
      'gpt validation is missing',
    ]);
  });

  it('disputes when the official key disagrees', () => {
    const i = inputs();
    (i.keys as Record<string, unknown>[])[0]!.official_key_index = 0;
    expect(run(i).evaluations[0]!.reasons).toEqual(['official_key_index=0 disagrees with answer_index=1']);
  });

  it('approves when the official key agrees', () => {
    const i = inputs();
    (i.keys as Record<string, unknown>[])[0]!.official_key_index = 1;
    expect(run(i).evaluations[0]!.approved).toBe(true);
  });

  it('disputes when any quote is not verbatim', () => {
    const i = inputs();
    (i.validators.claude as { source: unknown }[])[0]!.source = src('velocidad maxima en avenidas');
    const r = run(i);
    expect(r.evaluations[0]!.approved).toBe(false);
    expect(r.evaluations[0]!.reasons[0]).toMatch(/^claude: quote not found verbatim/);
  });

  it('requires 2 or 3 distinct options', () => {
    const dup = inputs({ questions: [{ id: 'q1', topic: 'vel', question: '¿?', options: ['60 km/h', '60  km/h', '80'], origin: 'manual' }] });
    expect(run(dup).evaluations[0]!.reasons).toContain('options are not distinct');
    const four = inputs({ questions: [{ id: 'q1', topic: 'vel', question: '¿?', options: ['a', 'b', 'c', 'd'], origin: 'manual' }] });
    expect(run(four).evaluations[0]!.reasons).toContain('options must have 2 or 3 entries');
  });

  it('accepts true/false questions', () => {
    const i = inputs({ questions: [{ id: 'q1', topic: 'vel', question: 'En avenidas se puede ir a 60 km/h.', options: ['Verdadero', 'Falso'], origin: 'official' }] });
    (i.keys as Record<string, unknown>[])[0]!.answer_index = 0;
    for (const v of ['claude', 'gpt'] as const) (i.validators[v] as Record<string, unknown>[])[0]!.answer_index = 0;
    expect(run(i).bank.questions[0]).toMatchObject({ options: ['Verdadero', 'Falso'], answerIndex: 0 });
  });

  it('rejects an answer index outside the options', () => {
    const i = inputs({ questions: [{ id: 'q1', topic: 'vel', question: '¿?', options: ['Verdadero', 'Falso'], origin: 'official' }] });
    (i.keys as Record<string, unknown>[])[0]!.answer_index = 2;
    for (const v of ['claude', 'gpt'] as const) (i.validators[v] as Record<string, unknown>[])[0]!.answer_index = 2;
    expect(run(i).evaluations[0]!.reasons).toEqual(['key answer_index is not a valid option index']);
  });

  it('checks that referenced images exist, including option images', () => {
    const q = { id: 'q1', topic: 'vel', question: '¿Cuál?', options: ['', '', 'Ninguna'], option_images: ['signs/a.png', 'signs/b.png', null], image: 'signs/q.png', origin: 'official' };
    const ok = run(inputs({ questions: [q] }));
    expect(ok.bank.questions[0]).toMatchObject({ image: 'signs/q.png', optionImages: ['signs/a.png', 'signs/b.png', null] });
    expect(ok.images).toEqual(['signs/a.png', 'signs/b.png', 'signs/q.png']);
    const missing = run(inputs({ questions: [q], imageExists: (p) => p !== 'signs/b.png' }));
    expect(missing.evaluations[0]!.reasons).toContain('option_images[1] "signs/b.png" does not exist');
    expect(missing.bank.questions).toHaveLength(0);
  });

  it('flags OCR pages and traps for an extra check but still approves', () => {
    const i = inputs();
    const key = (i.keys as Record<string, unknown>[])[0]!;
    key.trap = true;
    key.source = src('En calles la velocidad máxima es de 40 km/h', 14);
    const r = run(i);
    expect(r.evaluations[0]).toMatchObject({ approved: true, status: 'approved', lowConfidence: [] });
    expect(r.evaluations[0]!.extraCheck).toEqual(['OCR page cited: manual p.14 (key)', 'trap question']);
    expect(r.bank.questions[0]!.extraCheck).toBe(true);
  });

  it.each(['claude', 'gpt'] as const)('does not ship a question when %s has low confidence, even if all answers agree', (name) => {
    const i = inputs();
    (i.validators[name] as Record<string, unknown>[])[0]!.confidence = 'low';
    const r = run(i);
    expect(r.evaluations[0]).toMatchObject({ approved: false, status: 'low-confidence', reasons: [] });
    expect(r.evaluations[0]!.lowConfidence).toEqual([`${name} (low): ${name[0]}`]);
    expect(r.bank.questions).toHaveLength(0);
  });

  it('treats a missing or unexpected confidence value as not confident', () => {
    const i = inputs();
    delete (i.validators.claude as Record<string, unknown>[])[0]!.confidence;
    (i.validators.gpt as Record<string, unknown>[])[0]!.confidence = 'High';
    const r = run(i);
    expect(r.evaluations[0]!.status).toBe('low-confidence');
    expect(r.evaluations[0]!.lowConfidence).toEqual(['claude (confidence missing): c', 'gpt (confidence "High"): g']);
    expect(r.bank.questions).toHaveLength(0);
  });

  it('keeps a question that also fails another rule under disputed', () => {
    const i = inputs();
    (i.validators.gpt as Record<string, unknown>[])[0]!.confidence = 'low';
    (i.validators.gpt as Record<string, unknown>[])[0]!.answer_index = 2;
    const r = run(i);
    expect(r.evaluations[0]!.status).toBe('disputed');
    expect(r.evaluations[0]!.reasons).toEqual(['answers disagree (key=1, claude=1, gpt=2)']);
    expect(r.evaluations[0]!.lowConfidence).toEqual(['gpt (low): g']);
  });

  it('disputes duplicated ids', () => {
    const i = inputs();
    (i.keys as unknown[]).push({ ...(i.keys as object[])[0] });
    expect(run(i).evaluations[0]!.reasons).toContain('duplicate id in keys.json');
  });

  it('checks answer_text against the chosen option so reordered options are caught', () => {
    const ok = inputs();
    (ok.keys as Record<string, unknown>[])[0]!.answer_text = '60 km/h';
    (ok.validators.gpt as Record<string, unknown>[])[0]!.answer_text = '60  km/h';
    expect(run(ok).evaluations[0]!.approved).toBe(true);
    const reordered = inputs({ questions: [{ id: 'q1', topic: 'vel', question: '¿?', options: ['40 km/h', '80 km/h', '60 km/h'], origin: 'official' }] });
    (reordered.keys as Record<string, unknown>[])[0]!.answer_text = '60 km/h';
    expect(run(reordered).evaluations[0]!.reasons).toEqual(['key: answer_text "60 km/h" does not match option 1 "80 km/h"']);
  });

  it('accepts the option image path as answer_text for image-only options', () => {
    const q = { id: 'q1', topic: 'vel', question: '¿Cuál?', options: ['', '', 'Ninguna'], option_images: ['signs/a.png', 'signs/b.png', null], origin: 'official' };
    const i = inputs({ questions: [q] });
    (i.keys as Record<string, unknown>[])[0]!.answer_text = 'signs/b.png';
    expect(run(i).evaluations[0]!.approved).toBe(true);
  });

  it('treats any non-false ocr flag as OCR', () => {
    const p = { manual: indexPages([{ page: 13, text: P13, ocr: 'true' }], 'm') };
    expect(run(inputs({ pages: p })).evaluations[0]!.extraCheck).toEqual(['OCR page cited: manual p.13 (key, claude, gpt)']);
  });
});

describe('countStaleEntries', () => {
  it('counts list items and table data rows', () => {
    const md = ['# Excluded', '', '- 12: old speed limit', '- 40: removed sign', '  - nested note', '', '| id | why |', '|---|---|', '| 7 | stale |', '| 9 | stale |'].join('\n');
    expect(countStaleEntries(md)).toBe(4);
  });
});

describe('printed page numbers', () => {
  it('reads an Arabic or Roman number on the first non-empty line only', () => {
    expect(leadingPageNumber('86\nFranquicia para personas con discapacidad')).toEqual({ label: '86', value: 86 });
    expect(leadingPageNumber('\n  XIV \nEl reclamo')).toEqual({ label: 'XIV', value: 14 });
    expect(leadingPageNumber('Introducción\n4')).toBeNull();
    expect(leadingPageNumber('2023 en números')).toBeNull();
    expect(leadingPageNumber('IIII\n')).toBeNull();
    expect(leadingPageNumber('')).toBeNull();
  });

  it('keeps printed numbers that agree with a neighbouring page and drops stray ones', () => {
    const manual = indexPages(
      [
        { page: 1, text: '' },
        { page: 2, text: '1\nPresentación' },
        { page: 3, text: '2\nÍndice' },
        { page: 4, text: '40\nkm/h es el límite' },
        { page: 5, text: '4\nGlosario' },
        { page: 6, text: '5\nGlosario' },
      ],
      'manual',
    );
    expect([...manual.values()].map((p) => p.printed)).toEqual([null, '1', '2', null, '4', '5']);
    const guia = indexPages(
      [
        { page: 1, text: 'Secretaría de Transporte' },
        { page: 2, text: 'II\nÍndice' },
        { page: 3, text: 'III\nAutoridades' },
        { page: 4, text: 'Introducción' },
        { page: 5, text: 'V\nIntroducción' },
      ],
      'guia',
    );
    expect([...guia.values()].map((p) => p.printed)).toEqual([null, 'II', 'III', null, 'V']);
  });

  it('puts the printed numbers of the matched pages in the shipped source', () => {
    const numbered = {
      manual: indexPages(
        [
          { page: 11, text: '10\nIntroducción.' },
          { page: 12, text: `11\n${P12}` },
          { page: 13, text: `12\n${P13}` },
        ],
        'manual',
      ),
    };
    const single = run(inputs({ pages: numbered }));
    expect(single.bank.questions[0]!.source).toMatchObject({ page: 13, pageEnd: null, printedPage: '12', printedPageEnd: null });
    const range = inputs({ pages: numbered });
    (range.keys as Record<string, unknown>[])[0]!.source = src('línea de frenado. 12 La velocidad máxima', 12);
    expect(run(range).bank.questions[0]!.source).toMatchObject({ page: 12, pageEnd: 13, printedPage: '11', printedPageEnd: '12' });
    expect(run(inputs()).bank.questions[0]!.source).toMatchObject({ page: 13, printedPage: null });
  });
});

describe('normalizeImagePath', () => {
  it('strips content prefixes and refuses traversal', () => {
    expect(normalizeImagePath('content/images/signs/a.png')).toBe('signs/a.png');
    expect(normalizeImagePath('../secret.png')).toBeNull();
  });
});

describe('renderReport', () => {
  it('reports counts, disputes, extra checks and the stale count', () => {
    const i = inputs({
      questions: [
        { id: 'q1', topic: 'vel', question: '¿?', options: ['40', '60', '80'], origin: 'official' },
        { id: 'q2', topic: 'vel', question: '¿?', options: ['a|b', 'c'], origin: 'manual' },
      ],
    });
    const md = renderReport({ version: 'v1', result: run(i), staleCount: 3, fatal: null });
    expect(md).toContain('| Approved (shipped) | 1 |');
    expect(md).toContain('| Disputed (not shipped) | 1 |');
    expect(md).toContain('stale_or_unsupported.md) | 3 |');
    expect(md).toMatch(/\| q2 \| answer key is missing; claude validation is missing; gpt validation is missing \|/);
  });
  it('lists low-confidence questions with each validator note in their own section', () => {
    const q1 = { id: 'q1', topic: 'vel', question: '¿?', options: ['40', '60', '80'], origin: 'official' };
    const i = inputs({ questions: [q1, { ...q1, id: 'q3' }] });
    const key = (i.keys as Record<string, unknown>[])[0]!;
    (i.keys as unknown[]).push({ ...key, id: 'q3' });
    for (const name of ['claude', 'gpt'] as const) {
      const v = (i.validators[name] as Record<string, unknown>[])[0]!;
      (i.validators[name] as unknown[]).push({ ...v, id: 'q3', confidence: 'low', notes: `${name} | unsure about the 2019 rule` });
    }
    const md = renderReport({ version: 'v1', result: run(i), staleCount: 0, fatal: null });
    expect(md).toContain('| Approved (shipped) | 1 |');
    expect(md).toContain('| Disputed (not shipped) | 0 |');
    expect(md).toContain('| Low confidence (not shipped) | 1 |');
    expect(md).toContain('## Low confidence (not shipped)');
    expect(md).toContain('By origin: official 1, reported 0, manual 0.');
    expect(md).toContain('| q3 | claude (low): claude &#124; unsure about the 2019 rule / gpt (low): gpt &#124; unsure about the 2019 rule |');
  });
  it('marks zero approved as failed', () => {
    const md = renderReport({ version: 'v1', result: run(inputs({ validators: { claude: null, gpt: null } })), staleCount: null, fatal: null });
    expect(md).toContain('**FAILED:** zero questions approved');
  });
});
