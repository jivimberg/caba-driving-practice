#!/usr/bin/env python3
"""Build content/source/{manual,guia}.pages.json from the official PDFs.

Each page entry is {"page": <1-based PDF page index>, "text": ..., "ocr": bool}.
"text" is PyMuPDF's text layer for the page. When the page also has text that is
only printed inside images, the curated transcription in
content/source/image_text/<doc>_<NNN>.txt is appended after IMAGE_MARKER and
"ocr" is true. Transcriptions were made from 300 dpi renders and cross-checked
against tesseract (spa) output; see content/source/SOURCES.md.

Usage: python3 scripts/extract_sources.py <manual.pdf> <guia.pdf>
"""
import hashlib
import json
import sys
from pathlib import Path

import fitz

ROOT = Path(__file__).resolve().parent.parent
SRC = ROOT / "content" / "source"
IMAGE_MARKER = "[Texto incluido en imágenes de esta página (transcripción)]"


def sha256(path):
    h = hashlib.sha256()
    with open(path, "rb") as f:
        for chunk in iter(lambda: f.read(1 << 20), b""):
            h.update(chunk)
    return h.hexdigest()


def build(doc_name, pdf_path):
    doc = fitz.open(pdf_path)
    pages = []
    for i, page in enumerate(doc, start=1):
        text = page.get_text()
        extra = SRC / "image_text" / f"{doc_name}_{i:03d}.txt"
        ocr = False
        if extra.exists() and extra.read_text().strip():
            text = text.rstrip("\n") + "\n\n" + IMAGE_MARKER + "\n" + extra.read_text().strip() + "\n"
            ocr = True
        pages.append({"page": i, "text": text, "ocr": ocr})
    out = SRC / f"{doc_name}.pages.json"
    out.write_text(json.dumps(pages, ensure_ascii=False, indent=1) + "\n")
    print(f"{doc_name}: {len(pages)} pages, {sum(p['ocr'] for p in pages)} with image text, "
          f"sha256 {sha256(pdf_path)}")


def main():
    build("manual", sys.argv[1])
    build("guia", sys.argv[2])


if __name__ == "__main__":
    main()
