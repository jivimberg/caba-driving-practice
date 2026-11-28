#!/usr/bin/env python3
"""Self-check for the question bank (run before every PR).

Checks:
- content/source/*.pages.json shape.
- content/bank/questions.json: schema, ids, topics, 2-3 options, images exist,
  origin/official_id consistency, no answer leaks (no answer fields, image file names
  carry no answer hints, no duplicated questions/options).
- content/bank/keys.json: one key per question, answer_index in range, quote is a
  verbatim (whitespace-normalised) substring of the cited page, official questions
  carry official_key_index and agree with it.
- content/validation/*.json (if present): same quote check.
Prints a summary table. Exit code 1 on any error.

Usage: python3 scripts/extract_check.py
"""
import json
import re
import sys
import unicodedata
from collections import Counter
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
CONTENT = ROOT / "content"
QUESTION_KEYS = {"id", "topic", "question", "options", "image", "origin", "official_id", "option_images"}
KEY_KEYS = {"id", "answer_index", "answer_text", "explanation", "source", "trap", "official_key_index"}
ORIGINS = {"official", "reported", "manual"}
MIN_QUOTE_CHARS = 15  # same as scripts/verify-lib.ts
LEAKY_NAME = re.compile(r"(correct|correcta|respuesta|answer|ok|true|false|verdadero|falso|[_-][abc]\.)", re.I)

errors = []


def err(msg):
    errors.append(msg)


def norm(s):
    """Same normalisation as scripts/verify-lib.ts normalizeForMatch."""
    s = unicodedata.normalize("NFC", s)
    s = re.sub(r"[\u200B-\u200D\u2060\uFEFF]", "", s)
    s = re.sub(r"[\u2018\u2019\u201A\u201B\u2039\u203A]", "'", s)
    s = re.sub(r"[\u201C\u201D\u201E\u201F\u00AB\u00BB]", '"', s)
    return re.sub(r"\s+", " ", s).strip()


def load_pages():
    pages = {}
    for doc in ("manual", "guia"):
        data = json.loads((CONTENT / "source" / f"{doc}.pages.json").read_text())
        for i, p in enumerate(data, start=1):
            if set(p) != {"page", "text", "ocr"} or p["page"] != i or not isinstance(p["ocr"], bool):
                err(f"{doc}.pages.json entry {i} malformed")
            pages[(doc, p["page"])] = (norm(p["text"]), p["ocr"])
    return pages


def check_source(where, src, pages):
    if not isinstance(src, dict) or set(src) != {"doc", "page", "quote"}:
        err(f"{where}: source must be {{doc,page,quote}}")
        return None
    key = (src["doc"], src["page"])
    if key not in pages:
        err(f"{where}: unknown page {key}")
        return None
    quote = norm(src["quote"])
    if len(quote) < MIN_QUOTE_CHARS:
        err(f"{where}: quote shorter than {MIN_QUOTE_CHARS} characters")
    elif quote not in pages[key][0]:
        err(f"{where}: quote not found verbatim on {key}: {quote[:80]!r}")
    return pages[key][1]


def main():
    pages = load_pages()
    topics = {t["id"] for t in json.loads((CONTENT / "bank" / "topics.json").read_text())}
    questions = json.loads((CONTENT / "bank" / "questions.json").read_text())
    keys = json.loads((CONTENT / "bank" / "keys.json").read_text())

    seen_ids, seen_stems = set(), Counter()
    by_id = {}
    for q in questions:
        qid = q.get("id", "?")
        extra = set(q) - QUESTION_KEYS
        if extra:
            err(f"{qid}: unexpected fields {sorted(extra)}")
        if not re.fullmatch(r"q\d{4}", qid) or qid in seen_ids:
            err(f"{qid}: bad or duplicate id")
        seen_ids.add(qid)
        by_id[qid] = q
        if q.get("topic") not in topics:
            err(f"{qid}: unknown topic {q.get('topic')}")
        if q.get("origin") not in ORIGINS:
            err(f"{qid}: bad origin")
        if (q.get("origin") == "official") != ("official_id" in q):
            err(f"{qid}: official_id must be present iff origin is official")
        opts = q.get("options", [])
        if len(opts) not in (2, 3) or any(not isinstance(o, str) or not o.strip() for o in opts):
            err(f"{qid}: options must be 2 or 3 non-empty strings")
        if len({norm(o).lower() for o in opts}) != len(opts):
            err(f"{qid}: duplicated options")
        if len(opts) == 2 and q.get("origin") != "official" and opts != ["Verdadero.", "Falso."]:
            err(f"{qid}: 2-option questions must be Verdadero/Falso")
        if not q.get("question", "").strip():
            err(f"{qid}: empty question")
        imgs = [q.get("image")] + list(q.get("option_images") or [])
        if "option_images" in q and len(q["option_images"]) != len(opts):
            err(f"{qid}: option_images length must match options")
        for img in imgs:
            if img is None:
                continue
            if not (CONTENT / "images" / img).is_file():
                err(f"{qid}: missing image {img}")
            if LEAKY_NAME.search(Path(img).stem):
                err(f"{qid}: image name may leak the answer: {img}")
        seen_stems[(norm(q.get("question", "")), q.get("image"), tuple(opts))] += 1
    for k, n in seen_stems.items():
        if n > 1:
            err(f"duplicated question: {k[0][:60]!r}")

    key_ids = set()
    ocr_keys = 0
    for k in keys:
        kid = k.get("id", "?")
        if set(k) - KEY_KEYS or not {"id", "answer_index", "explanation", "source", "trap"} <= set(k):
            err(f"key {kid}: bad fields {sorted(k)}")
        if kid not in by_id:
            err(f"key {kid}: no such question")
            continue
        if kid in key_ids:
            err(f"key {kid}: duplicate")
        key_ids.add(kid)
        q = by_id[kid]
        n = len(q["options"])
        if not isinstance(k.get("answer_index"), int) or not 0 <= k["answer_index"] < n:
            err(f"key {kid}: answer_index out of range")
        elif norm(k.get("answer_text", "")) != norm(q["options"][k["answer_index"]]):
            err(f"key {kid}: answer_text does not match the chosen option")
        if not isinstance(k.get("trap"), bool):
            err(f"key {kid}: trap must be bool")
        if not k.get("explanation", "").strip():
            err(f"key {kid}: empty explanation")
        if q["origin"] == "official":
            if k.get("official_key_index") != k.get("answer_index"):
                err(f"key {kid}: approved official question must match official_key_index")
        elif "official_key_index" in k:
            err(f"key {kid}: official_key_index only for official questions")
        if check_source(f"key {kid}", k.get("source"), pages):
            ocr_keys += 1
    for qid in seen_ids - key_ids:
        err(f"{qid}: question without key")

    validation_dir = CONTENT / "validation"
    for vf in sorted(validation_dir.glob("*.json")) if validation_dir.exists() else []:
        for v in json.loads(vf.read_text()):
            vid = v.get("id", "?")
            if vid not in by_id:
                err(f"{vf.name} {vid}: no such question")
                continue
            if v.get("source"):
                check_source(f"{vf.name} {vid}", v["source"], pages)

    topic_count = Counter(by_id[k["id"]]["topic"] for k in keys if k.get("id") in by_id)
    trap_count = Counter(by_id[k["id"]]["topic"] for k in keys if k.get("trap") and k.get("id") in by_id)
    origin_count = Counter(q["origin"] for q in questions)
    print(f"{'topic':<24}{'questions':>10}{'traps':>7}")
    for t in sorted(topics):
        print(f"{t:<24}{topic_count[t]:>10}{trap_count[t]:>7}")
    print(f"{'TOTAL':<24}{sum(topic_count.values()):>10}{sum(trap_count.values()):>7}")
    print("origins:", dict(origin_count), "| with image:", sum(1 for q in questions if q.get("image")),
          "| keys quoting OCR/transcribed pages:", ocr_keys)
    print("pages with image text:", {d: sorted(p for (dd, p), (_, o) in pages.items() if dd == d and o)
                                     for d in ("manual", "guia")})
    if errors:
        print(f"\n{len(errors)} ERROR(S):")
        for e in errors:
            print(" -", e)
        sys.exit(1)
    print("\nOK: all checks passed")


if __name__ == "__main__":
    main()
