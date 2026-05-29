#!/usr/bin/env python3
import argparse
import json
import re
from pathlib import Path

from pypdf import PdfReader


QUESTION_RE = re.compile(r"(?:^|\n)\s*(\d{1,3})\.\s+", re.MULTILINE)
OPTION_RE = re.compile(r"(?:^|\n)\s*\(([a-dA-D])\)\s+")


def normalize_space(value):
    return re.sub(r"[ \t]+", " ", value.replace("\r", "\n")).strip()


def extract_text(pdf_path):
    reader = PdfReader(str(pdf_path))
    pages = []
    for index, page in enumerate(reader.pages):
        try:
            text = page.extract_text() or ""
        except Exception:
            text = ""
        pages.append({"page": index + 1, "text": normalize_space(text)})
    return pages


def parse_options(block):
    matches = list(OPTION_RE.finditer(block))
    if len(matches) < 2:
        return normalize_space(block), []

    question_text = normalize_space(block[: matches[0].start()])
    options = []
    for index, match in enumerate(matches):
        end = matches[index + 1].start() if index + 1 < len(matches) else len(block)
        options.append(normalize_space(block[match.end() : end]))
    return question_text, options


def parse_questions(text, paper):
    matches = list(QUESTION_RE.finditer(text))
    questions = []
    for index, match in enumerate(matches):
        end = matches[index + 1].start() if index + 1 < len(matches) else len(text)
        number = int(match.group(1))
        if number < 1 or number > 200:
            continue
        block = text[match.end() : end]
        question_text, options = parse_options(block)
        if len(question_text) < 20 or len(options) < 4:
            continue
        questions.append(
            {
                "id": f"upsc-cse-prelims-{paper['year']}-{paper['paperCode'].lower()}-q{number:03d}",
                "sourceType": "official",
                "sourceUrl": paper["url"],
                "sourceFile": paper["localPath"],
                "exam": "UPSC CSE",
                "stage": "Prelims",
                "paper": paper["paperName"],
                "paperCode": paper["paperCode"],
                "year": paper["year"],
                "questionNumber": number,
                "topic": "Unclassified",
                "subtopic": "Unclassified",
                "difficulty": "unknown",
                "question": question_text,
                "statements": [],
                "options": options,
                "answerIndex": None,
                "explanation": "",
                "reasoningHints": [],
                "eliminationHints": [],
                "tags": [],
                "reviewStatus": "machine_extracted_needs_review"
            }
        )
    return questions


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--manifest", required=True)
    parser.add_argument("--out", required=True)
    parser.add_argument("--report", required=True)
    args = parser.parse_args()

    manifest_path = Path(args.manifest)
    manifest = json.loads(manifest_path.read_text())
    all_questions = []
    report = []

    for paper in manifest.get("papers", []):
        local_path = Path(paper.get("localPath", ""))
        if not local_path.exists():
            report.append({**paper, "status": "missing_pdf", "textChars": 0, "questionCount": 0})
            continue

        pages = extract_text(local_path)
        full_text = "\n\n".join(page["text"] for page in pages)
        text_chars = len(full_text.strip())
        questions = parse_questions(full_text, paper) if text_chars else []
        status = "parsed" if questions else ("needs_ocr" if not text_chars else "needs_review_text")

        all_questions.extend(questions)
        report.append(
            {
                **paper,
                "status": status,
                "pageCount": len(pages),
                "textChars": text_chars,
                "questionCount": len(questions)
            }
        )

    Path(args.out).parent.mkdir(parents=True, exist_ok=True)
    Path(args.report).parent.mkdir(parents=True, exist_ok=True)
    Path(args.out).write_text(json.dumps(all_questions, indent=2, ensure_ascii=False))
    Path(args.report).write_text(json.dumps(report, indent=2, ensure_ascii=False))


if __name__ == "__main__":
    main()
