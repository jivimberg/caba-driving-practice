#!/usr/bin/env python3
"""Build the published bank from the authoring files.

Inputs (authoring, contain answers; validators must not read them):
  content/bank/author/official_review.json  one entry per official question:
      {official_id, question, options, image, official_key_index, topic, status,
       answer_index, explanation, source, trap, reason}
      status: "approved" (2023 source supports the official key), "stale" (2023 source
      contradicts it), "unsupported" (2023 source can't settle it), "out_of_scope".
  content/bank/author/manual_questions.json  questions written from the 2023 manual/guía:
      {id, topic, question, options, image, origin, answer_index, explanation, source, trap}

Outputs:
  content/bank/questions.json   (no answers)
  content/bank/keys.json        (answers)
  content/bank/stale_or_unsupported.md

Usage: python3 scripts/extract_bank.py
"""
import json
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
BANK = ROOT / "content" / "bank"
LETTERS = "ABC"


def official_qid(n):
    return f"q{n:04d}"


def main():
    review = json.loads((BANK / "author" / "official_review.json").read_text())
    manual = json.loads((BANK / "author" / "manual_questions.json").read_text())
    questions, keys, excluded = [], [], []
    for r in review:
        if r["status"] != "approved":
            excluded.append(r)
            continue
        if r["answer_index"] != r["official_key_index"]:
            raise SystemExit(f"official {r['official_id']}: approved but answer != official key")
        qid = official_qid(r["official_id"])
        questions.append({"id": qid, "topic": r["topic"], "question": r["question"],
                          "options": r["options"], "image": r["image"], "origin": "official",
                          "official_id": r["official_id"]})
        keys.append({"id": qid, "answer_index": r["answer_index"],
                     "answer_text": r["options"][r["answer_index"]],
                     "explanation": r["explanation"],
                     "source": r["source"], "trap": r["trap"],
                     "official_key_index": r["official_key_index"]})
    for m in manual:
        q = {k: m[k] for k in ("id", "topic", "question", "options", "image", "origin")}
        if m.get("option_images"):
            q["option_images"] = m["option_images"]
        questions.append(q)
        key = {k: m[k] for k in ("id", "answer_index", "explanation", "source", "trap")}
        key["answer_text"] = m["options"][m["answer_index"]]
        keys.append(key)
    questions.sort(key=lambda q: q["id"])
    keys.sort(key=lambda k: k["id"])
    (BANK / "questions.json").write_text(json.dumps(questions, ensure_ascii=False, indent=1) + "\n")
    (BANK / "keys.json").write_text(json.dumps(keys, ensure_ascii=False, indent=1) + "\n")

    lines = [
        "# Official questions left out of the bank",
        "",
        "GCBA's 2019 \"Preguntas de examen - Categoría B\" was written for the 2019 manual. These official",
        "questions are **not** in `questions.json`: the 2023 manual and the guía contradict the official key",
        "(`stale`), don't let you settle the answer (`unsupported`), or the topic is outside the manual",
        "(`out_of_scope`). Page numbers are 1-based PDF pages (manual printed page + 1).",
        "",
        "| official_id | status | question | official key | 2023 source | reason |",
        "|---|---|---|---|---|---|",
    ]
    for r in sorted(excluded, key=lambda r: r["official_id"]):
        key = r["official_key_index"]
        key_txt = f"{LETTERS[key]}. {r['options'][key]}"
        src = r.get("source")
        src_txt = f"{src['doc']} p.{src['page']}: “{src['quote']}”" if src else "—"
        img = " (con imagen)" if r["image"] else ""
        cells = [str(r["official_id"]), r["status"], r["question"] + img, key_txt, src_txt, r["reason"]]
        lines.append("| " + " | ".join(c.replace("|", "&#124;").replace("\n", " ") for c in cells) + " |")
    lines.append("")
    (BANK / "stale_or_unsupported.md").write_text("\n".join(lines))
    print(f"questions {len(questions)} (official {len(review) - len(excluded)}, manual {len(manual)}), "
          f"excluded official {len(excluded)}")


if __name__ == "__main__":
    main()
