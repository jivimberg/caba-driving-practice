// Pure logic of the verify gate. scripts/verify.ts does the file I/O.
import type { BankFile, BankQuestion, BankTopic, Origin, SourceDoc } from '../app/src/lib/bank-types.ts';

export const MIN_QUOTE_CHARS = 15;
export const DOCS: readonly SourceDoc[] = ['manual', 'guia'];
const ORIGINS: readonly Origin[] = ['official', 'reported', 'manual'];
export const VALIDATORS = ['claude', 'gpt'] as const;
export type ValidatorName = (typeof VALIDATORS)[number];

const ZERO_WIDTH = /[\u200B-\u200D\u2060\uFEFF]/g;
const SINGLE_QUOTES = /[\u2018\u2019\u201A\u201B\u2039\u203A]/g;
const DOUBLE_QUOTES = /[\u201C\u201D\u201E\u201F\u00AB\u00BB]/g;

/** Only whitespace and quote style are normalized. Accents, case and punctuation must match. */
export function normalizeForMatch(text: string): string {
  return text
    .normalize('NFC')
    .replace(ZERO_WIDTH, '')
    .replace(SINGLE_QUOTES, "'")
    .replace(DOUBLE_QUOTES, '"')
    .replace(/\s+/g, ' ')
    .trim();
}

export interface PageText {
  text: string;
  ocr: boolean;
  /** Number printed on the page itself ("86", "XIV"), or null when absent or not corroborated. Display only. */
  printed: string | null;
}
export type PagesByDoc = Partial<Record<SourceDoc, Map<number, PageText>>>;

const ROMAN = /^(?=[IVXLC])C{0,3}(?:XC|XL|L?X{0,3})(?:IX|IV|V?I{0,3})$/;
const romanValue = (s: string) => {
  const v: Record<string, number> = { I: 1, V: 5, X: 10, L: 50, C: 100 };
  let n = 0;
  for (let i = 0; i < s.length; i++) n += v[s[i]!]! < (v[s[i + 1] ?? ''] ?? 0) ? -v[s[i]!]! : v[s[i]!]!;
  return n;
};

/** The page's own number: its first non-empty line, when that line is only an Arabic or Roman number. */
export function leadingPageNumber(rawText: string): { label: string; value: number } | null {
  const first = rawText
    .split(/\r?\n/)
    .map((l) => l.trim())
    .find((l) => l.length > 0);
  if (!first) return null;
  if (/^\d{1,4}$/.test(first)) return { label: String(Number(first)), value: Number(first) };
  if (ROMAN.test(first)) return { label: first, value: romanValue(first) };
  return null;
}

export function indexPages(raw: unknown, label: string): Map<number, PageText> {
  if (!Array.isArray(raw)) throw new Error(`${label} must be a JSON array`);
  const pages = new Map<number, PageText>();
  const numbered: { page: number; label: string; offset: number }[] = [];
  for (const entry of raw) {
    const page = toInt(get(entry, 'page'));
    const text = get(entry, 'text');
    if (page === null || typeof text !== 'string') throw new Error(`${label}: every entry needs an integer "page" and a string "text"`);
    if (pages.has(page)) throw new Error(`${label}: duplicate page ${page}`);
    // Anything other than an explicit false/absent counts as OCR, so a typo can't skip the extra check.
    const ocr = get(entry, 'ocr');
    pages.set(page, { text: normalizeForMatch(text), ocr: ocr !== undefined && ocr !== null && ocr !== false, printed: null });
    const lead = leadingPageNumber(text);
    if (lead) numbered.push({ page, label: lead.label, offset: lead.value - page });
  }
  // Trust a printed number only when the nearest numbered page before or after it has the same
  // printed-minus-PDF offset, so a stray number at the top of a page can't mislabel it.
  numbered.sort((a, b) => a.page - b.page);
  numbered.forEach((n, i) => {
    if (numbered[i - 1]?.offset === n.offset || numbered[i + 1]?.offset === n.offset) pages.get(n.page)!.printed = n.label;
  });
  return pages;
}

export type QuoteMatch =
  | { ok: true; doc: SourceDoc; page: number; pageEnd: number | null; ocr: boolean; drift: string | null; quote: string }
  | { ok: false; reason: string };

/** Looks for the quote on the cited page, then on page ±1, then across the page boundary. */
export function matchQuote(pages: PagesByDoc, source: unknown, who: string): QuoteMatch {
  const doc = get(source, 'doc');
  const page = toInt(get(source, 'page'));
  const quote = get(source, 'quote');
  if (!isDoc(doc)) return { ok: false, reason: `${who}: source.doc must be one of ${DOCS.join(', ')}` };
  if (page === null) return { ok: false, reason: `${who}: source.page must be an integer` };
  if (typeof quote !== 'string' || !quote.trim()) return { ok: false, reason: `${who}: source.quote is missing` };
  const docPages = pages[doc];
  if (!docPages) return { ok: false, reason: `${who}: source document "${doc}" is not available` };
  const needle = normalizeForMatch(quote);
  if (needle.length < MIN_QUOTE_CHARS) {
    return { ok: false, reason: `${who}: quote is shorter than ${MIN_QUOTE_CHARS} characters` };
  }
  if (![page - 1, page, page + 1].some((p) => docPages.has(p))) {
    return { ok: false, reason: `${who}: ${doc} p.${page} does not exist` };
  }
  const candidates = [[page], [page - 1], [page + 1], [page, page + 1], [page - 1, page]];
  for (const span of candidates) {
    const texts = span.map((p) => docPages.get(p));
    if (texts.some((t) => !t)) continue;
    const haystack = texts.map((t) => t!.text).join(' ');
    if (!haystack.includes(needle)) continue;
    const first = span[0]!;
    const last = span.length > 1 ? span[1]! : null;
    let drift: string | null = null;
    if (last !== null) drift = `${who}: cited ${doc} p.${page}, quote spans p.${first}-${last}`;
    else if (first !== page) drift = `${who}: cited ${doc} p.${page}, quote found on p.${first}`;
    return { ok: true, doc, page: first, pageEnd: last, ocr: texts.some((t) => t!.ocr), drift, quote: quote.trim() };
  }
  return { ok: false, reason: `${who}: quote not found verbatim on ${doc} p.${page} (±1)` };
}

export function normalizeImagePath(raw: string): string | null {
  let p = raw.trim().replace(/^\.\//, '');
  p = p.replace(/^content\/images\//, '').replace(/^images\//, '');
  if (!p || p.startsWith('/') || p.includes('\\') || p.split('/').includes('..')) return null;
  return p;
}

export function parseTopics(raw: unknown): BankTopic[] {
  const nameOf = (o: unknown) => get(o, 'name') ?? get(o, 'title') ?? get(o, 'label') ?? get(o, 'nombre');
  if (Array.isArray(raw)) {
    return raw.map((t) => {
      if (typeof t === 'string') return { id: t, name: t };
      const id = idOf(t);
      if (!id) throw new Error('topics.json: every topic needs an id');
      const name = nameOf(t);
      return { id, name: typeof name === 'string' && name.trim() ? name.trim() : id };
    });
  }
  if (raw && typeof raw === 'object') {
    return Object.entries(raw).map(([id, v]) => {
      const name = typeof v === 'string' ? v : nameOf(v);
      return { id, name: typeof name === 'string' && name.trim() ? name.trim() : id };
    });
  }
  throw new Error('topics.json must be an array or an object');
}

/** Counts excluded questions in stale_or_unsupported.md: one per list item or table data row. */
export function countStaleEntries(markdown: string): number {
  const lines = markdown.split(/\r?\n/);
  const isSeparator = (l: string) => /^\s*\|?\s*:?-{3,}:?\s*(\|\s*:?-{3,}:?\s*)*\|?\s*$/.test(l);
  let count = 0;
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i]!;
    if (/^ {0,1}([-*+]|\d+[.)])\s+\S/.test(line)) count++;
    else if (/^\s*\|/.test(line) && !isSeparator(line) && !isSeparator(lines[i + 1] ?? '')) count++;
  }
  return count;
}

export interface VerifyInputs {
  questions: unknown;
  keys: unknown;
  validators: Record<ValidatorName, unknown | null>;
  topics: BankTopic[];
  pages: PagesByDoc;
  imageExists: (relativePath: string) => boolean;
}

export type EvaluationStatus = 'approved' | 'disputed' | 'low-confidence';

export interface Evaluation {
  id: string;
  approved: boolean;
  /** disputed: some rule failed. low-confidence: every rule passed but a validator is not confident. */
  status: EvaluationStatus;
  reasons: string[];
  /** One entry per validator whose confidence is not "high", with its note. */
  lowConfidence: string[];
  extraCheck: string[];
  drift: string[];
}

export interface VerifyResult {
  bank: BankFile;
  evaluations: Evaluation[];
  /** Origin of every question in the bank, approved or not, for reporting. */
  originById: Map<string, string>;
  warnings: string[];
  images: string[];
  total: number;
}

export function verify(inputs: VerifyInputs, opts: { version: string; fixture: boolean }): VerifyResult {
  if (!Array.isArray(inputs.questions)) throw new Error('questions.json must be a JSON array');
  if (!Array.isArray(inputs.keys)) throw new Error('keys.json must be a JSON array');
  const warnings: string[] = [];
  const questions = indexById(inputs.questions, 'questions.json', warnings);
  const keys = indexById(inputs.keys, 'keys.json', warnings);
  const validators = {} as Record<ValidatorName, Indexed | null>;
  for (const name of VALIDATORS) {
    const raw = inputs.validators[name];
    if (raw === null) {
      warnings.push(`validation/${name}.json is missing: no question can be approved`);
      validators[name] = null;
    } else if (!Array.isArray(raw)) {
      throw new Error(`validation/${name}.json must be a JSON array`);
    } else {
      validators[name] = indexById(raw, `validation/${name}.json`, warnings);
    }
  }
  for (const [label, idx] of [['keys.json', keys], ...VALIDATORS.map((v) => [`validation/${v}.json`, validators[v]] as const)] as const) {
    for (const id of idx?.map.keys() ?? []) {
      if (!questions.map.has(id)) warnings.push(`${label}: entry "${id}" has no question`);
    }
  }
  const topicIds = new Set(inputs.topics.map((t) => t.id));
  const evaluations: Evaluation[] = [];
  const approved: BankQuestion[] = [];
  const images = new Set<string>();
  const originById = new Map<string, string>();
  for (const [id, q] of questions.map) {
    originById.set(id, String(get(q, 'origin') ?? '?'));
    const duplicated = [questions, keys, validators.claude, validators.gpt]
      .filter((idx) => idx?.duplicates.has(id))
      .map((idx) => idx!.label);
    const result = evaluateQuestion(id, q, keys.map.get(id), validators, inputs, duplicated);
    evaluations.push(result.evaluation);
    if (result.question) {
      approved.push(result.question);
      result.images.forEach((p) => images.add(p));
      if (!topicIds.has(result.question.topic)) warnings.push(`${id}: topic "${result.question.topic}" is not in topics.json`);
    }
  }
  return {
    bank: {
      producer: 'scripts/verify',
      schema: 1,
      version: opts.version,
      fixture: opts.fixture,
      topics: inputs.topics,
      questions: approved,
    },
    evaluations,
    originById,
    warnings,
    images: [...images].sort(),
    total: questions.map.size,
  };
}

function evaluateQuestion(
  id: string,
  q: unknown,
  key: unknown,
  validators: Record<ValidatorName, Indexed | null>,
  inputs: VerifyInputs,
  duplicated: string[],
): { evaluation: Evaluation; question?: BankQuestion; images: string[] } {
  const reasons: string[] = [];
  const extraCheck: string[] = [];
  const lowConfidence: string[] = [];
  const drift: string[] = [];
  const images: string[] = [];
  for (const label of duplicated) reasons.push(`duplicate id in ${label}`);

  const topic = str(get(q, 'topic'));
  const text = str(get(q, 'question'));
  if (!topic) reasons.push('topic is missing');
  if (!text) reasons.push('question text is missing');

  const origin = get(q, 'origin');
  if (!ORIGINS.includes(origin as Origin)) reasons.push(`origin must be one of ${ORIGINS.join(', ')}`);

  const checkImage = (raw: unknown, label: string): string | null => {
    if (raw === undefined || raw === null) return null;
    if (typeof raw !== 'string') {
      reasons.push(`${label} must be a path or null`);
      return null;
    }
    const rel = normalizeImagePath(raw);
    if (!rel) {
      reasons.push(`${label} has an invalid path "${raw}"`);
      return null;
    }
    if (!inputs.imageExists(rel)) {
      reasons.push(`${label} "${raw}" does not exist`);
      return null;
    }
    images.push(rel);
    return rel;
  };
  const image = checkImage(get(q, 'image'), 'image');

  const rawOptions = get(q, 'options');
  const options: string[] = Array.isArray(rawOptions) ? rawOptions.map((o) => (typeof o === 'string' ? o.trim() : '')) : [];
  let optionImages: (string | null)[] | null = null;
  if (!Array.isArray(rawOptions) || (rawOptions.length !== 2 && rawOptions.length !== 3)) {
    reasons.push('options must have 2 or 3 entries');
  } else {
    if (rawOptions.some((o) => typeof o !== 'string')) reasons.push('options must be strings');
    const rawOptionImages = get(q, 'option_images');
    if (rawOptionImages !== undefined && rawOptionImages !== null) {
      if (!Array.isArray(rawOptionImages) || rawOptionImages.length !== rawOptions.length) {
        reasons.push('option_images must have one entry per option');
      } else {
        optionImages = rawOptionImages.map((p, i) => checkImage(p, `option_images[${i}]`));
      }
    }
    const signatures = options.map((o, i) => {
      const img = optionImages?.[i] ?? null;
      if (!o && !img) reasons.push(`option ${i} has no text and no image`);
      return `${normalizeForMatch(o).toLowerCase()}|${img ?? ''}`;
    });
    if (new Set(signatures).size !== signatures.length) reasons.push('options are not distinct');
  }

  const inRange = (n: number | null) => n !== null && n >= 0 && n < options.length;
  // Optional answer_text binds a verdict to the option it judged, so reordered options can't ship a wrong answer.
  const checkAnswerText = (entry: unknown, who: string, answer: number | null) => {
    const raw = get(entry, 'answer_text');
    if (raw === undefined || raw === null || answer === null || !inRange(answer)) return;
    if (typeof raw !== 'string') {
      reasons.push(`${who}: answer_text must be a string`);
      return;
    }
    const img = optionImages?.[answer] ?? null;
    const matchesText = normalizeForMatch(raw) === normalizeForMatch(options[answer] ?? '');
    const matchesImage = img !== null && normalizeImagePath(raw) === img;
    if (!matchesText && !matchesImage) reasons.push(`${who}: answer_text "${raw}" does not match option ${answer} "${options[answer]}"`);
  };

  let keyMatch: QuoteMatch | null = null;
  const keyAnswer = toInt(get(key, 'answer_index'));
  const explanation = str(get(key, 'explanation'));
  const trapRaw = get(key, 'trap');
  if (key === undefined) {
    reasons.push('answer key is missing');
  } else {
    if (!inRange(keyAnswer)) reasons.push('key answer_index is not a valid option index');
    if (!explanation) reasons.push('key explanation is missing');
    if (trapRaw !== undefined && typeof trapRaw !== 'boolean') reasons.push('key trap must be a boolean');
    checkAnswerText(key, 'key', keyAnswer);
    keyMatch = matchQuote(inputs.pages, get(key, 'source'), 'key');
    const officialKey = get(key, 'official_key_index');
    if (officialKey !== undefined && officialKey !== null && toInt(officialKey) !== keyAnswer) {
      reasons.push(`official_key_index=${String(officialKey)} disagrees with answer_index=${String(keyAnswer)}`);
    }
  }
  const trap = trapRaw === true;

  const answers: string[] = [`key=${keyAnswer ?? '?'}`];
  let agree = keyAnswer !== null;
  const matches: [string, QuoteMatch][] = keyMatch ? [['key', keyMatch]] : [];
  for (const name of VALIDATORS) {
    const idx = validators[name];
    const entry = idx?.map.get(id);
    if (!entry) {
      reasons.push(`${name} validation is missing`);
      agree = false;
      continue;
    }
    const answer = toInt(get(entry, 'answer_index'));
    answers.push(`${name}=${answer ?? '?'}`);
    if (answer === null || answer !== keyAnswer) agree = false;
    checkAnswerText(entry, name, answer);
    matches.push([name, matchQuote(inputs.pages, get(entry, 'source'), name)]);
    // Fail closed: anything other than an explicit "high" (low, missing, a typo) blocks the question.
    const confidence = get(entry, 'confidence');
    if (confidence !== 'high') {
      const notes = str(get(entry, 'notes'));
      const label = confidence === 'low' ? 'low' : `confidence ${confidence === undefined ? 'missing' : JSON.stringify(confidence)}`;
      lowConfidence.push(`${name} (${label})${notes ? `: ${notes}` : ''}`);
    }
  }
  if (!agree && answers.length === VALIDATORS.length + 1) reasons.push(`answers disagree (${answers.join(', ')})`);
  const ocrPages = new Map<string, string[]>();
  for (const [who, m] of matches) {
    if (!m.ok) reasons.push(m.reason);
    else {
      if (m.drift) drift.push(m.drift);
      if (m.ocr) {
        const where = `${m.doc} p.${m.page}${m.pageEnd ? `-${m.pageEnd}` : ''}`;
        ocrPages.set(where, [...(ocrPages.get(where) ?? []), who]);
      }
    }
  }
  for (const [where, who] of ocrPages) extraCheck.push(`OCR page cited: ${where} (${who.join(', ')})`);
  if (trap) extraCheck.push('trap question');

  const status: EvaluationStatus = reasons.length > 0 ? 'disputed' : lowConfidence.length > 0 ? 'low-confidence' : 'approved';
  const approved = status === 'approved';
  const evaluation: Evaluation = { id, approved, status, reasons, lowConfidence, extraCheck: approved ? extraCheck : [], drift };
  if (!approved || !keyMatch?.ok || keyAnswer === null) return { evaluation, images: [] };
  const officialId = get(q, 'official_id');
  return {
    evaluation,
    images,
    question: {
      id,
      topic,
      question: text,
      options,
      optionImages,
      image,
      origin: origin as Origin,
      officialId: officialId === undefined || officialId === null ? null : String(officialId),
      answerIndex: keyAnswer,
      explanation,
      source: {
        doc: keyMatch.doc,
        page: keyMatch.page,
        pageEnd: keyMatch.pageEnd,
        printedPage: inputs.pages[keyMatch.doc]?.get(keyMatch.page)?.printed ?? null,
        printedPageEnd: keyMatch.pageEnd === null ? null : (inputs.pages[keyMatch.doc]?.get(keyMatch.pageEnd)?.printed ?? null),
        quote: keyMatch.quote,
      },
      trap,
      extraCheck: extraCheck.length > 0,
    },
  };
}

export interface ReportInput {
  version: string;
  result: VerifyResult | null;
  staleCount: number | null;
  fatal: string | null;
}

export function renderReport({ version, result, staleCount, fatal }: ReportInput): string {
  const cell = (s: string) => s.replace(/\|/g, '&#124;').replace(/\r?\n/g, ' ');
  const out: string[] = ['# Verification report', '', `Content version: \`${version}\``, ''];
  if (fatal) out.push(`**FAILED:** ${fatal}. Nothing can ship.`, '');
  if (!result) return out.join('\n');
  const approved = result.evaluations.filter((e) => e.status === 'approved');
  const disputed = result.evaluations.filter((e) => e.status === 'disputed');
  const lowConf = result.evaluations.filter((e) => e.status === 'low-confidence');
  const extra = approved.filter((e) => e.extraCheck.length > 0);
  const driftList = result.evaluations.filter((e) => e.drift.length > 0);
  const byOrigin = new Map<string, number>();
  for (const q of result.bank.questions) byOrigin.set(q.origin, (byOrigin.get(q.origin) ?? 0) + 1);
  const lowByOrigin = new Map<string, number>();
  for (const e of lowConf) {
    const o = result.originById.get(e.id) ?? '?';
    lowByOrigin.set(o, (lowByOrigin.get(o) ?? 0) + 1);
  }
  if (!fatal) {
    out.push(approved.length === 0 ? '**FAILED:** zero questions approved. Nothing can ship.' : `**PASSED:** ${approved.length} questions approved.`, '');
  }
  out.push(
    '| Metric | Count |',
    '|---|---|',
    `| Questions in bank | ${result.total} |`,
    `| Approved (shipped) | ${approved.length} |`,
    `| Disputed (not shipped) | ${disputed.length} |`,
    `| Low confidence (not shipped) | ${lowConf.length} |`,
    `| Approved, needs extra check | ${extra.length} |`,
    `| Official questions excluded as stale or unsupported (stale_or_unsupported.md) | ${staleCount ?? 'file missing'} |`,
    '',
    `Approved by origin: ${ORIGINS.map((o) => `${o} ${byOrigin.get(o) ?? 0}`).join(', ')}.`,
    '',
    '## Disputed (not shipped)',
    '',
  );
  if (disputed.length === 0) out.push('None.', '');
  else {
    out.push('| id | reasons |', '|---|---|');
    for (const e of disputed) {
      const low = e.lowConfidence.map((l) => l.split(':')[0]!);
      out.push(`| ${cell(e.id)} | ${cell([...e.reasons, ...(low.length ? [`also not confident: ${low.join(', ')}`] : [])].join('; '))} |`);
    }
    out.push('');
  }
  out.push(
    '## Low confidence (not shipped)',
    '',
    'Key, Claude and GPT agree and every quote checks out, but at least one validator was not confident. These never ship.',
    '',
  );
  if (lowConf.length === 0) out.push('None.', '');
  else {
    out.push(`By origin: ${ORIGINS.map((o) => `${o} ${lowByOrigin.get(o) ?? 0}`).join(', ')}.`, '', '| id | validator notes |', '|---|---|');
    for (const e of lowConf) out.push(`| ${cell(e.id)} | ${cell(e.lowConfidence.join(' / '))} |`);
    out.push('');
  }
  out.push('## Needs extra check (shipped, check by hand)', '', 'Approved questions citing an OCR page or marked as trap.', '');
  if (extra.length === 0) out.push('None.', '');
  else {
    out.push('| id | why |', '|---|---|');
    for (const e of extra) out.push(`| ${cell(e.id)} | ${cell(e.extraCheck.join('; '))} |`);
    out.push('');
  }
  out.push('## Page drift (±1)', '');
  if (driftList.length === 0) out.push('None.', '');
  else {
    out.push('| id | details |', '|---|---|');
    for (const e of driftList) out.push(`| ${cell(e.id)} | ${cell(e.drift.join('; '))} |`);
    out.push('');
  }
  out.push('## Warnings', '');
  if (result.warnings.length === 0) out.push('None.', '');
  else out.push(...result.warnings.map((w) => `- ${w}`), '');
  return out.join('\n');
}

interface Indexed {
  label: string;
  map: Map<string, unknown>;
  duplicates: Set<string>;
}

function indexById(entries: unknown[], label: string, warnings: string[]): Indexed {
  const map = new Map<string, unknown>();
  const duplicates = new Set<string>();
  entries.forEach((entry, i) => {
    const id = idOf(entry);
    if (!id) {
      warnings.push(`${label}: entry #${i} has no id and was ignored`);
      return;
    }
    if (map.has(id)) duplicates.add(id);
    else map.set(id, entry);
  });
  return { label, map, duplicates };
}

function get(obj: unknown, key: string): unknown {
  return obj && typeof obj === 'object' ? (obj as Record<string, unknown>)[key] : undefined;
}

function idOf(obj: unknown): string | null {
  const id = get(obj, 'id');
  if (typeof id === 'number' && Number.isFinite(id)) return String(id);
  return typeof id === 'string' && id.trim() ? id.trim() : null;
}

function str(v: unknown): string {
  return typeof v === 'string' ? v.trim() : '';
}

function toInt(v: unknown): number | null {
  if (typeof v === 'number' && Number.isInteger(v)) return v;
  if (typeof v === 'string' && /^-?\d+$/.test(v.trim())) return Number(v.trim());
  return null;
}

function isDoc(v: unknown): v is SourceDoc {
  return DOCS.includes(v as SourceDoc);
}
