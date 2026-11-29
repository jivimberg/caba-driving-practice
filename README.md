# caba-driving-practice

Práctica offline para el examen teórico de licencia de conducir (auto, categoría B) de CABA.

A small installable web app (PWA) for iPhone and Android. After the first load it works fully offline: the app, every question and every sign image are cached on the phone. No accounts, no backend; progress lives in the phone's storage and can be exported/imported as a JSON file.

## Using it on the iPhone

1. Open the GitHub Pages URL in Safari (with internet, once).
2. Share → **Agregar a inicio** (Add to Home Screen).
3. Open it from the home screen. When the home screen says "✓ Lista para usar sin conexión" it works in airplane mode.

When new questions are published, the app shows "Hay una versión nueva…" with an **Actualizar** button.

## Modes

- **Práctica diaria**: rounds of 10. Up to half of each round is pending mistakes, then unseen questions, then questions still being learned. A missed question comes back 3 questions later in the same round.
- **Simulacro**: 40 random questions, 45 minute timer, pass with 34. No feedback until the end; the results list every question with the correct answer, explanation, quote and page. The timer keeps running if you leave the app. **These numbers are not officially confirmed**; change them in [`app/src/config.ts`](app/src/config.ts).
- **Repasar errores**: only missed questions that are not mastered yet.

A question is **mastered** after 3 correct answers in a row on 3 different calendar days. Any miss resets it. After every answer you see the correct option, the explanation, the verbatim quote from the manual with its page, and where the question comes from: "Pregunta oficial GCBA", "Reportada en el examen" or "Del manual".

Pages are shown as printed in the document ("pág. 86" in the manual, "pág. XIV" in the guía), not as the PDF page index. The gate reads each page's printed number from the first line of `content/source/<doc>.pages.json` and only trusts it when a neighbouring page has the same offset. A page without a printed number is shown as "pág. N del PDF". The gate still matches quotes by PDF page.

Options are shown in a new random order every time a question appears (a simulacro keeps its order until the end), so answers can't be learned by position. The content files keep their order and grading always uses `answer_index`. These keep their original order: Verdadero/Falso, image-only options, and questions whose options point at other options or at lettered labels ("Ninguna de las anteriores", "Ambas respuestas, A y B…", "Opción A.", "Los vehículos A y C."). The detection lives in [`app/src/lib/shuffle.ts`](app/src/lib/shuffle.ts).

Gamification: countdown to the exam (Dec 9, 2026), exam-readiness meter (40% mastery, 60% average of the last 3 simulacros), daily goal (default 30, editable in Ajustes), daily-goal streak, mastery per topic, combos and stars per round.

## How questions are verified

Correctness is enforced by a gate, [`scripts/verify.ts`](scripts/verify.ts). The app ships only what the gate writes to `app/public/data/bank.json`. A question is **approved** only if all of these hold:

- The key's `answer_index`, Claude's and GPT's `answer_index` are equal, and `official_key_index` (when present) equals them too.
- If the key or a validator entry includes `answer_text`, it must match the option at its `answer_index` (text, or the image path for image-only options). This catches options edited or reordered after validation, so including it is strongly recommended.
- The key quote and both validator quotes appear verbatim on the cited page of `content/source/<doc>.pages.json`. Only whitespace and quote style (“ ” « » ‘ ’) are normalized; accents, case and punctuation must match. Page ±1 and quotes crossing into the next page are accepted and listed under "Page drift". Quotes shorter than 15 characters are rejected.
- It has 2 or 3 non-empty, distinct options (text or image), and every referenced image exists.
- Ids are unique across questions, keys and validator files.
- Both Claude and GPT report `confidence: "high"`. A `low` (or missing or unexpected) confidence from either validator keeps the question out, even when everything else agrees. These are listed with each validator's note under "Low confidence (not shipped)" in the report.

Approved questions that cite an OCR page or are marked `trap` still ship but are listed under "Needs extra check" in `content/validation/report.md`. The report also lists every disputed question with its reasons and the number of excluded official questions in `content/bank/stale_or_unsupported.md` (one per list item or table row).

`npm run build` runs the gate first and fails if content is missing, a file is malformed, or zero questions are approved. A failed run deletes any previous bank so a stale one can never ship. The Vite build itself also refuses a bank that was not produced by the gate or that is the test fixture.

### Content contract

```
content/
  bank/topics.json                 [{id, name}]
  bank/questions.json              [{id, topic, question, options[2|3], image, option_images?, origin, official_id?}]
  bank/keys.json                   [{id, answer_index, answer_text?, explanation, source:{doc, page, quote}, trap, official_key_index?}]
  bank/stale_or_unsupported.md     excluded official questions
  source/manual.pages.json         [{page, text, ocr}]
  source/guia.pages.json           [{page, text, ocr}]
  images/...                       question and option images, paths relative to content/images
  validation/claude.json           [{id, answer_index, answer_text?, source:{doc, page, quote}, confidence, notes}]
  validation/gpt.json              same shape
  validation/report.md             written by the gate
```

`origin` is `official`, `reported` or `manual`. `options` may be `["Verdadero", "Falso"]`. `option_images` has one entry per option (path or `null`); an option may have empty text if it has an image. Any `ocr` value other than `false` counts as OCR.

If a bank update changes a question's text, options or correct answer, the app resets that question's mastery and puts it back in "Repasar errores".

## Development

Requires Node 22.18+ (TypeScript runs natively).

```sh
npm install
npm run dev          # verify the test fixture, then start Vite (shows a "Datos de prueba" banner)
npm run dev:content  # same with the real content/
npm run verify       # run the gate on content/ and write content/validation/report.md
npm run build        # gate + production build into dist/
npm run lint         # eslint + tsc
npm test             # unit tests (gate, mastery, selection, stats)
npm run e2e          # fixture build + Playwright: offline, answering, mistakes, simulacro
npm run icons        # re-render PNG icons from app/public/icon.svg
```

The fixture in [`app/tests/fixtures/content`](app/tests/fixtures/content) is fake sample data (16 questions: 2 deliberately disputed, 1 low confidence) used by `dev` and the e2e tests. It can never be deployed.

## Deploy

[`.github/workflows/deploy.yml`](.github/workflows/deploy.yml) deploys to GitHub Pages on every push to `main`: unit tests, gate, build, and a final check that the bank is real, verified data. The verify report is added to the job summary. [`.github/workflows/ci.yml`](.github/workflows/ci.yml) runs lint, unit and e2e tests on pull requests, plus the gate when `content/` exists.

The site is unlisted: every page has `<meta name="robots" content="noindex, nofollow">` and the app includes a `robots.txt` that disallows crawling.
