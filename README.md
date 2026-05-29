# learnOS UPSC OS

v1.0.1 MVP for an AI-powered UPSC operating system: practice questions, weak-area analytics, a mentor layer, and the beginning of an official UPSC PYQ data pipeline.

## Run

```bash
npm run dev
```

Open `http://localhost:5173`.

## AI wrapper options

The app tries providers in this order:

1. Local Ollama, when `TRY_OLLAMA=1` or `OLLAMA_URL` is set.
2. Gemini, when `GEMINI_API_KEY` is set.
3. OpenRouter, when `OPENROUTER_API_KEY` is set. The default model is a free-tagged model.
4. Offline rules, always available.

Examples:

```bash
TRY_OLLAMA=1 OLLAMA_MODEL=llama3.1 npm run dev
GEMINI_API_KEY=your_key npm run dev
OPENROUTER_API_KEY=your_key npm run dev
```

## UPSC question data

`data/questions.json` currently contains demo UPSC-style questions so the product can run immediately.

The v1.0.1 data foundation targets official UPSC Civil Services Preliminary papers:

```bash
npm run upsc:discover
npm run upsc:download
npm run upsc:extract
```

Source: official UPSC pages, including `https://www.upsc.gov.in/examinations/previous-question-papers?field_exam_name_value=civil+services+%28Preliminary%29`.

The pipeline stores raw PDFs under `data/raw/upsc-prelims`, which is ignored by git, and writes extracted questions to `data/upsc/questions.json` when PDF text is available. Scanned image PDFs are marked in `data/upsc/extraction-report.json` as `needs_ocr`.

Current v1.0.1 discovery found 27 official Civil Services Preliminary PDFs covering 2014-2026. The pipeline still searches from 2000 onward, but UPSC's reachable official archive pages did not expose 2000-2013 through the checked routes.

The target normalized schema is:

```json
{
  "id": "official-prelims-2024-gs1-q001",
  "sourceType": "official",
  "exam": "UPSC CSE",
  "stage": "Prelims",
  "paper": "GS Paper I",
  "year": 2024,
  "topic": "Polity",
  "subtopic": "Parliament",
  "difficulty": "medium",
  "question": "...",
  "statements": [],
  "options": ["...", "...", "...", "..."],
  "answerIndex": 0,
  "explanation": "...",
  "tags": ["..."]
}
```

## Product wedge

This is intentionally not a coaching-site clone. The wedge is daily decision support:

- what to revise
- what to skip
- which topics are leaking marks
- how to turn mock attempts into tomorrow's study plan
