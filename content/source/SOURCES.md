# Sources

All questions must be answerable from these two official GCBA documents, which the official page
["Material de estudio para el examen teórico"](https://buenosaires.gob.ar/gobierno-y-vinculo-ciudadano/licencias-de-conducir/material-de-estudio-para-examen-teorico)
lists for the car (category B) theory exam in the Ciudad Autónoma de Buenos Aires.

| doc id | Document | File used | SHA-256 | Pages |
|---|---|---|---|---|
| `manual` | Manual de conducción de vehículos urbanos de cuatro ruedas (2023) | <https://buenosaires.gob.ar/sites/default/files/2026-11/MANUAL_Vehiculo_4Ruedas.pdf>, downloaded 2026-11-28 | `bb45c3faccd7e7627a1a5b007359cd97da431b14e83922246f0ec605e1b8c61b` | 200 |
| `guia` | Guía práctica de siniestros viales ("¿Qué hacer ante la ocurrencia de un siniestro vial?") | <https://static.buenosaires.gob.ar/sites/default/files/2023-02/Gu%C3%ADa%20pr%C3%A1ctica%20siniestros%20viales.pdf>, downloaded 2026-11-28 | `e48edf120ac7c84321338ef074f6fda7facdd6af5a881b9b05beb7206f3317b5` | 24 |

- The 2026-11 manual upload is text-identical, page by page, to the 2024-11 file
  `MANUAL_Vehiculo_4Ruedas_2023 SA.pdf` (Wayback copy, SHA-256 `69c6e1c5…`): no new edition.
- The PDFs are not committed (72 MB); `scripts/extract_sources.py` rebuilds the text from them.

## Page numbers

`page` in `*.pages.json` and in every `source` is the **1-based PDF page index**.

- Manual: the number printed on the page is `page - 1` (PDF page 1 is the cover). Example: the speed
  limits are on PDF page 72, printed "71"; alcohol limits on PDF page 91, printed "90"; the
  principiante rules on PDF page 47, printed "46".
- Guía: PDF page index equals the printed roman numeral (PDF page 7 is "VII").

## Category B scope

The manual's own reading list for category B (PDF p.3): Introducción, Capítulos 1-5, Anexo I
(Automóviles particulares) and Anexo IV (Señales viales). That is PDF pages 14-122 and 184-198.
Anexo II (pasajeros) and Anexo III (carga) text is extracted too but no question uses it.

## Text extraction

`python3 scripts/extract_sources.py <manual.pdf> <guia.pdf>` writes
`content/source/manual.pages.json` and `content/source/guia.pages.json`:

- `text` is PyMuPDF's text layer of the page, unmodified (hyphenation and bullets as in the PDF).
- Many pages print key content only inside images (speed limits, alcohol limits, lights, adverse
  conditions, road signs, traffic lights). For category-B pages, that text was transcribed by hand
  from 150-300 dpi renders into `content/source/image_text/<doc>_<NNN>.txt` and cross-checked against
  tesseract 5 (`spa`) output. The script appends it to the page text after the line
  `[Texto incluido en imágenes de esta página (transcripción)]` and sets `"ocr": true`.
- Transcription conventions: wording, spelling (including the manual's own typos, e.g.
  "Figuero Alcorta"), numbers and units exactly as printed; one printed line or label per line;
  when a figure pairs a label with a value, they are joined as `Label: value` (or `Label - value`) and
  a final `NOTE:` line explains the layout. Only `:`/`-`/`+`/`=` separators and `NOTE:` lines are added.
- Quotes from `ocr: true` pages that fall after the marker come from a transcription, not from the
  PDF text layer; the verify step should flag them for a visual check against the PDF page.

## Official question bank

`content/bank/questions.json` entries with `"origin": "official"` come verbatim from GCBA's
"Preguntas de examen - Categoría B" (Dirección General Habilitación de Conductores y Transporte,
153 pages, created 2019-07-02), originally at
`https://www.buenosaires.gob.ar/sites/gcaba/files/copia_de_examen_-_categoria_b_1.pdf`
(Wayback capture 2021-06-03; SHA-256 `35490f88bbb3197d4ee76b281078fec9cd4dbb021be7607b2d52ce7d607fe3b4`).

- `official_id` is the question's 1-based order of appearance in that PDF (the PDF does not number
  them). `scripts/extract_official.py` parses it: 458 questions (389 with 3 options, 69 true/false),
  274 with an image. The officially marked answer is the option printed in bold blue.
- Images are crops of each question's figure area, saved as `content/images/official/o<official_id>.jpg`
  (labels A/B/C inside composite images are part of the original figure). Option order must be
  kept as published: several options say "Opción A", "Ambas respuestas, A y B…" or refer to labelled
  images.
- The bank was written for the 2019 manual. Every official key was re-derived from the 2023 manual
  or the guía; questions whose official key the 2023 text contradicts or doesn't support are left
  out of `questions.json` and listed in `content/bank/stale_or_unsupported.md`.
