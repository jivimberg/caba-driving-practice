#!/usr/bin/env python3
"""Parse GCBA's official "Preguntas de examen - Categoría B" PDF.

Outputs (private, not committed) a JSON with every question, its options, the
officially marked option (blue text) and the page regions of its images, and
crops each question's images into content/images/official/o<NNN>.png.

The PDF does not number its questions; official_id is the 1-based order of
appearance in the PDF.

Usage: python3 scripts/extract_official.py <official.pdf> <out.json>
"""
import json
import re
import sys
from pathlib import Path

import fitz

BLUE = 0x14C3FF
GRAY = 0xB7B7B7
HEAD = re.compile(r"^(CAP[IÍ]TULO\s*\d+|ANEXO\s+[IVX]+\.?.*|INTRODUCCI[OÓ]N)\s*$")
OPT = re.compile(r"^([A-Fa-f])\.\s*(.*)$")
ROOT = Path(__file__).resolve().parent.parent
IMG_DIR = ROOT / "content" / "images" / "official"


def page_items(page):
    items = []
    seps = []
    for dr in page.get_drawings():
        r = dr["rect"]
        if r.width > 400 and 0.5 < r.height < 3 and 70 < r.y0 < 780:
            if not any(abs(r.y0 - y) < 3 for y in seps):
                seps.append(r.y0)
    items.extend((y, 0, "SEP", None) for y in seps)
    for b in page.get_text("dict")["blocks"]:
        x0, y0, x1, y1 = b["bbox"]
        if b["type"] == 1:
            if y1 < 70 or y0 > 770:
                continue
            items.append((y0, x0, "IMG", fitz.Rect(b["bbox"])))
            continue
        for line in b["lines"]:
            spans = [
                s for s in line["spans"]
                if s["color"] != GRAY and not s["font"].startswith("Arial")
            ]
            text = "".join(s["text"] for s in spans)
            if not text.strip():
                continue
            visible = [s for s in spans if s["text"].strip()]
            bold = all("Bold" in s["font"] for s in visible)
            blue_chars = sum(len(s["text"].strip()) for s in visible if s["color"] == BLUE)
            # The official key is rendered in bold blue; p.127 has one stray regular-weight blue option.
            key_chars = sum(len(s["text"].strip()) for s in visible
                            if s["color"] == BLUE and "Bold" in s["font"])
            total = sum(len(s["text"].strip()) for s in visible)
            items.append((line["bbox"][1], line["bbox"][0], "L",
                          {"text": text, "bold": bold, "blue": blue_chars, "key": key_chars,
                           "total": total}))
    items.sort(key=lambda t: (round(t[0]), t[1]))
    return items


def new_question(chapter, pno, stem):
    return {"chapter": chapter, "page": pno, "stem": stem, "options": [], "images": [],
            "late_images": []}


def parse(pdf_path):
    doc = fitz.open(pdf_path)
    questions, cur, chapter, started = [], None, None, False
    # Why the current question may be complete: "sep" (rule drawn after its options) or
    # "page" (page break after >= 2 options; a following A./B. line may still continue it).
    closed = None

    def flush():
        if cur is not None and cur["options"]:
            questions.append(cur)

    for pno, page in enumerate(doc, start=1):
        if cur is not None and len(cur["options"]) >= 2:
            closed = closed or "page"
        for _, _, kind, obj in page_items(page):
            if kind == "SEP":
                if cur is not None and cur["options"]:
                    closed = "sep"
                continue
            if kind == "IMG":
                if closed:
                    flush()
                    cur, closed = new_question(chapter, pno, ""), None
                if cur is not None and not cur["options"]:
                    cur["images"].append((pno, list(obj)))
                elif cur is not None:
                    cur["late_images"].append((pno, list(obj)))
                continue
            text = re.sub(r"\s+", " ", obj["text"]).strip()
            is_blue = obj["blue"] > 0
            is_key = obj["total"] and obj["key"] * 2 >= obj["total"]
            if obj["bold"] and not is_blue and HEAD.match(text):
                chapter, started = text, True
                continue
            if not started:
                continue
            m = OPT.match(text)
            if m and cur is not None and closed != "sep":
                letter = m.group(1).upper()
                n = len(cur["options"])
                expected = chr(ord("A") + n)
                # Source typo on p.148: third option labelled "D." instead of "C.".
                if letter == expected or (n == 2 and letter == "D"):
                    cur["options"].append({"letter": expected, "text": m.group(2), "marked": bool(is_key)})
                    closed = None
                    continue
            if closed or (obj["bold"] and not is_blue):
                if cur is None or cur["options"]:
                    flush()
                    cur, closed = new_question(chapter, pno, text), None
                else:
                    cur["stem"] += " " + text
                continue
            if cur is None:
                continue
            if cur["options"]:
                opt = cur["options"][-1]
                opt["text"] += " " + text
                if is_key:
                    opt["marked"] = True
            else:
                cur["stem"] += " " + text
    flush()
    for i, q in enumerate(questions, start=1):
        q["official_id"] = i
        q["stem"] = re.sub(r"\s+", " ", q["stem"]).strip()
        for o in q["options"]:
            o["text"] = re.sub(r"\s+", " ", o["text"]).strip()
    return doc, questions


def save_jpeg(pix, path):
    from PIL import Image
    if pix.n != 3 or pix.alpha:
        pix = fitz.Pixmap(fitz.csRGB, pix, 0)
    img = Image.frombytes("RGB", (pix.width, pix.height), pix.samples)
    img.save(path, "JPEG", quality=80, optimize=True, progressive=True)


def crop_images(doc, questions):
    IMG_DIR.mkdir(parents=True, exist_ok=True)
    for q in questions:
        regions = q["images"]
        if not regions:
            q["image"] = None
            continue
        by_page = {}
        for pno, bbox in regions:
            r = fitz.Rect(bbox)
            by_page[pno] = by_page[pno] | r if pno in by_page else r
        pixmaps = [doc[p - 1].get_pixmap(dpi=110, clip=r, alpha=False)
                   for p, r in sorted(by_page.items())]
        name = f"o{q['official_id']:03d}.jpg"
        if len(pixmaps) == 1:
            save_jpeg(pixmaps[0], IMG_DIR / name)
        else:
            w = max(p.width for p in pixmaps)
            h = sum(p.height for p in pixmaps)
            out = fitz.Pixmap(fitz.csRGB, fitz.IRect(0, 0, w, h), False)
            out.clear_with(255)
            y = 0
            for p in pixmaps:
                p.set_origin(0, y)
                out.copy(p, p.irect)
                y += p.height
            save_jpeg(out, IMG_DIR / name)
        q["image"] = f"official/{name}"


def main():
    pdf_path, out_path = sys.argv[1], sys.argv[2]
    doc, questions = parse(pdf_path)
    crop_images(doc, questions)
    Path(out_path).write_text(json.dumps(questions, ensure_ascii=False, indent=1))
    marked = [sum(o["marked"] for o in q["options"]) for q in questions]
    print("questions", len(questions))
    print("options", {n: sum(1 for q in questions if len(q["options"]) == n) for n in (2, 3, 4)})
    print("with image", sum(1 for q in questions if q["image"]))
    bad = [q["official_id"] for q, m in zip(questions, marked) if m != 1]
    print("not exactly one marked:", bad)
    late = [q["official_id"] for q in questions if q["late_images"]]
    print("images after options:", late)


if __name__ == "__main__":
    main()
