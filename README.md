# learnOS UPSC OS

First MVP for an AI-powered UPSC operating system: practice questions, weak-area analytics, and an AI mentor layer that works with free/local options before paid APIs.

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

To fetch official UPSC Civil Services Preliminary question-paper PDFs into `data/raw/upsc-prelims`, run:

```bash
npm run fetch:upsc-papers
```

Source: the official UPSC previous question papers page at `https://upsc.gov.in/examinations/previous-question-papers?field_exam_name_value=civil+services+%28Preliminary%29`.

The fetcher stores PDFs and a manifest. The next data step is a parser/review workflow that converts the PDFs into this schema:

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
