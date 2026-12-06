#!/usr/bin/env python3
"""Convert explicitly approved standalone review packages into course sources."""
from __future__ import annotations

import html
import json
import runpy
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
CONTENT = ROOT / "Context" / "content"
RELEASE = CONTENT / "release-manifest.json"


def esc(value: object) -> str:
    return html.escape(str(value), quote=False)


def table_html(headers, rows) -> str:
    head = "".join(f"<th scope=\"col\">{esc(h)}</th>" for h in headers)
    body = "".join("<tr>" + "".join(f"<td>{esc(c)}</td>" for c in row) + "</tr>" for row in rows)
    return f"<div class=\"table-wrap\"><table><thead><tr>{head}</tr></thead><tbody>{body}</tbody></table></div>"


def harappa_sections() -> list[dict]:
    data = runpy.run_path(str(CONTENT / "task-03-harappa" / "chapter_data.py"))
    out = []
    for index, section in enumerate(data["SECTIONS"], 1):
        bits = []
        for kind, payload in section["parts"]:
            if kind == "h3":
                bits.append(f"<h3>{payload}</h3>")
            elif kind == "p":
                bits.append(f"<p>{payload}</p>")
            elif kind == "table":
                bits.append(table_html(payload["headers"], payload["rows"]))
        bits.append(f"<p lang=\"te\">{section['bridge']}</p>")
        bits.append(f"<pre class=\"steps\">{esc(section['diagram'])}</pre>")
        out.append({"id": f"harappa-s{index:02d}", "title": section["title"], "body": "".join(bits), "te": section["bridge"], "sources": section["sourceids"]})
    return out


def number_sections() -> list[dict]:
    data = runpy.run_path(str(CONTENT / "advanced-number-system" / "lesson_data.py"))
    out = []
    for index, section in enumerate(data["S"], 1):
        body = [f"<p>{section['cue']}</p>", "<h3>Proof path</h3><ol>"]
        body.extend(f"<li>{item}</li>" for item in section["proof"])
        body.extend(["</ol>", f"<p><strong>Fast valid method:</strong> {section['fast']}</p>", f"<p><strong>Common trap:</strong> {section['trap']}</p>", f"<p lang=\"te\">{section['te']}</p>"])
        out.append({"id": f"advanced-number-system-s{index:02d}", "title": section["title"], "body": "".join(body), "te": section["te"], "sources": ["AUTHOR-PROOF", "ORIGINAL-NS-2026"]})
    return out


def series_sections() -> list[dict]:
    data = runpy.run_path(str(CONTENT / "advanced-series" / "lesson_data.py"))
    out = []
    for index, unit in enumerate(data["UNITS"], 1):
        body = [f"<p>{unit['lead']}</p>"]
        for title, text in unit["heads"]:
            body.append(f"<h3>{title}</h3><p>{text}</p>")
        body.extend([f"<p lang=\"te\">{unit['telugu']}</p>", f"<p><strong>Recall:</strong> {unit['recall']}</p>"])
        out.append({"id": f"advanced-series-s{index:02d}", "title": unit["title"], "body": "".join(body), "te": unit["telugu"], "sources": ["SERIES-FINAL-REVIEW", "ORIGINAL-SERIES-2026"]})
    return out


def copy_questions(source_id: str, target_id: str, concept_id: str) -> None:
    if source_id == "task-03-harappa":
        legacy = CONTENT / "task-008b1" / "subjects" / "harappa"
        source = json.loads((legacy / "questions.json").read_text(encoding="utf-8"))
        source += json.loads((legacy / "questions-supplementary.json").read_text(encoding="utf-8"))
        source += json.loads((CONTENT / source_id / "questions.json").read_text(encoding="utf-8"))
    else:
        source = json.loads((CONTENT / source_id / "questions.json").read_text(encoding="utf-8"))
    for question in source:
        question["status"] = "PUBLISHED"
        question["ownerReviewStatus"] = "APPROVED"
        question.setdefault("version", 1)
        question.setdefault("conceptIds", [concept_id])
        question.setdefault("provenance", {"sourceType": "ORIGINAL_PRACTICE", "note": "Owner-approved original practice."})
    (CONTENT / target_id / "questions.json").write_text(json.dumps(source, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")


def write_package(target_id: str, title: str, subject: str, concept_id: str, sections: list[dict], source_id: str) -> None:
    folder = CONTENT / target_id
    folder.mkdir(exist_ok=True)
    (folder / "teaching-content.json").write_text(json.dumps(sections, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    copy_questions(source_id, target_id, concept_id)
    (folder / "lesson.json").write_text(json.dumps({"schema_version": 1, "title": title, "subject": subject, "concept_id": concept_id, "learning_objectives": ["Apply the taught method to unseen questions", "Explain why distractors fail"], "status": "APPROVED"}, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    (folder / "publication.json").write_text(json.dumps({"schema_version": 1, "status": "APPROVED", "approvedBy": "owner", "approvedAt": "2026-12-06", "packetId": "P01"}, indent=2) + "\n", encoding="utf-8")


def main() -> None:
    write_package("harappa", "Harappan Civilisation", "History", "concept.ind.history.harappa", harappa_sections(), "task-03-harappa")
    write_package("advanced-number-system", "P01 Advanced Number System", "Mental Ability", "concept.advanced-number-system", number_sections(), "advanced-number-system")
    write_package("advanced-series", "P01 Advanced Series Reasoning", "Mental Ability", "concept.advanced-series", series_sections(), "advanced-series")
    release = json.loads(RELEASE.read_text(encoding="utf-8"))
    included = set(release.get("includedChapterIds") or [])
    included.update({"harappa", "advanced-number-system", "advanced-series", "polity-nature", "const-framing", "national-income"})
    release["includedChapterIds"] = sorted(included)
    practice = set(release.get("practicePublishedChapterIds") or [])
    practice.update({"harappa", "advanced-number-system", "advanced-series"})
    release["practicePublishedChapterIds"] = sorted(practice)
    release["excludedMissingChapterIds"] = [x for x in (release.get("excludedMissingChapterIds") or []) if x != "concept.ind.history.harappa"]
    RELEASE.write_text(json.dumps(release, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    print("promoted canonical packages: harappa, advanced-number-system, advanced-series")


if __name__ == "__main__":
    main()
