// Verify gate CLI. Writes the app's bank (approved questions only) and the report.
// Usage: node scripts/verify.ts --content <dir> [--out app/public/data] [--report <file>] [--fixture]
import { createHash } from 'node:crypto';
import { cpSync, existsSync, mkdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { parseArgs } from 'node:util';
import {
  DOCS,
  VALIDATORS,
  countStaleEntries,
  indexPages,
  parseTopics,
  renderReport,
  verify,
  type PagesByDoc,
  type ValidatorName,
  type VerifyResult,
} from './verify-lib.ts';

const { values } = parseArgs({
  options: {
    content: { type: 'string' },
    out: { type: 'string', default: 'app/public/data' },
    report: { type: 'string' },
    fixture: { type: 'boolean', default: false },
  },
});
if (!values.content) {
  console.error('Usage: node scripts/verify.ts --content <dir> [--out <dir>] [--report <file>] [--fixture]');
  process.exit(2);
}
const contentDir = resolve(values.content);
const outDir = resolve(values.out);
const reportPath = resolve(values.report ?? join(contentDir, 'validation', 'report.md'));
const hash = createHash('sha256');

function readText(rel: string): string | null {
  const path = join(contentDir, rel);
  if (!existsSync(path)) return null;
  const text = readFileSync(path, 'utf8');
  hash.update(rel).update('\0').update(text).update('\0');
  return text;
}

function readJson(rel: string, required: boolean): unknown | null {
  const text = readText(rel);
  if (text === null) {
    if (required) throw new Error(`${join(values.content!, rel)} not found`);
    return null;
  }
  try {
    return JSON.parse(text);
  } catch (e) {
    throw new Error(`${rel} is not valid JSON: ${(e as Error).message}`, { cause: e });
  }
}

// Never leave a previous bank behind: a failed verify must also fail the build.
rmSync(outDir, { recursive: true, force: true });

let result: VerifyResult | null = null;
let fatal: string | null = null;
let staleCount: number | null = null;
try {
  const questions = readJson('bank/questions.json', true);
  const keys = readJson('bank/keys.json', true);
  const topics = parseTopics(readJson('bank/topics.json', true));
  const pages: PagesByDoc = {};
  for (const doc of DOCS) {
    const raw = readJson(`source/${doc}.pages.json`, false);
    if (raw !== null) pages[doc] = indexPages(raw, `source/${doc}.pages.json`);
  }
  if (Object.keys(pages).length === 0) throw new Error('no source/*.pages.json found');
  const validators = {} as Record<ValidatorName, unknown | null>;
  for (const name of VALIDATORS) validators[name] = readJson(`validation/${name}.json`, false);
  const stale = readText('bank/stale_or_unsupported.md');
  staleCount = stale === null ? null : countStaleEntries(stale);
  const imagesDir = join(contentDir, 'images');
  result = verify(
    { questions, keys, validators, topics, pages, imageExists: (p) => statSync(join(imagesDir, p), { throwIfNoEntry: false })?.isFile() === true },
    { version: hash.digest('hex').slice(0, 12), fixture: values.fixture },
  );
  if (result.bank.questions.length === 0) fatal = 'zero questions approved';
  else {
    mkdirSync(outDir, { recursive: true });
    for (const rel of result.images) cpSync(join(imagesDir, rel), join(outDir, 'images', rel));
    result.bank.questions = result.bank.questions.map((q) => ({
      ...q,
      image: q.image && `data/images/${q.image}`,
      optionImages: q.optionImages && q.optionImages.map((p) => p && `data/images/${p}`),
    }));
    writeFileSync(join(outDir, 'bank.json'), JSON.stringify(result.bank));
  }
} catch (e) {
  fatal = (e as Error).message;
}

const version = result?.bank.version ?? 'n/a';
mkdirSync(dirname(reportPath), { recursive: true });
writeFileSync(reportPath, renderReport({ version, result, staleCount, fatal }));

if (result) {
  const count = (s: string) => result!.evaluations.filter((e) => e.status === s).length;
  console.log(
    `verify: ${count('approved')}/${result.total} approved, ${count('disputed')} disputed, ${count('low-confidence')} low confidence. Report: ${reportPath}`,
  );
}
if (fatal) {
  rmSync(outDir, { recursive: true, force: true });
  console.error(`verify FAILED: ${fatal}`);
  process.exit(1);
}
