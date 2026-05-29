import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { existsSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PORT = Number(process.env.PORT || 5173);
const HOST = process.env.HOST || "127.0.0.1";
const DATA_PATH = path.join(__dirname, "data", "questions.json");
const PUBLIC_DIR = path.join(__dirname, "public");

const mimeTypes = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".svg": "image/svg+xml",
  ".ico": "image/x-icon"
};

async function loadQuestions() {
  const raw = await readFile(DATA_PATH, "utf8");
  return JSON.parse(raw);
}

function sendJson(res, status, payload) {
  res.writeHead(status, { "content-type": "application/json; charset=utf-8" });
  res.end(JSON.stringify(payload));
}

async function readJsonBody(req) {
  const chunks = [];
  for await (const chunk of req) chunks.push(chunk);
  if (!chunks.length) return {};
  return JSON.parse(Buffer.concat(chunks).toString("utf8"));
}

function filterQuestions(questions, searchParams) {
  const topic = searchParams.get("topic");
  const year = searchParams.get("year");
  const difficulty = searchParams.get("difficulty");
  const q = searchParams.get("q")?.toLowerCase();

  return questions.filter((item) => {
    if (topic && item.topic !== topic) return false;
    if (year && String(item.year) !== year) return false;
    if (difficulty && item.difficulty !== difficulty) return false;
    if (q) {
      const haystack = [item.question, item.topic, item.subtopic, ...(item.tags || [])].join(" ").toLowerCase();
      if (!haystack.includes(q)) return false;
    }
    return true;
  });
}

function analyzeAttempt(questions, answers) {
  const byTopic = new Map();
  let correct = 0;
  let attempted = 0;
  const misses = [];

  for (const question of questions) {
    const answer = answers[question.id];
    const topicStats = byTopic.get(question.topic) || { topic: question.topic, total: 0, attempted: 0, correct: 0 };
    topicStats.total += 1;
    if (answer !== undefined && answer !== null && answer !== "") {
      attempted += 1;
      topicStats.attempted += 1;
      if (Number(answer) === question.answerIndex) {
        correct += 1;
        topicStats.correct += 1;
      } else {
        misses.push({
          id: question.id,
          topic: question.topic,
          subtopic: question.subtopic,
          chosen: question.options[Number(answer)],
          correct: question.options[question.answerIndex],
          explanation: question.explanation
        });
      }
    }
    byTopic.set(question.topic, topicStats);
  }

  const topicBreakdown = [...byTopic.values()]
    .map((topic) => ({
      ...topic,
      accuracy: topic.attempted ? Math.round((topic.correct / topic.attempted) * 100) : 0
    }))
    .sort((a, b) => a.accuracy - b.accuracy || b.total - a.total);

  const score = attempted ? Math.round((correct / attempted) * 100) : 0;
  const weakTopics = topicBreakdown.filter((topic) => topic.attempted && topic.accuracy < 60).map((topic) => topic.topic);
  const untouchedTopics = topicBreakdown.filter((topic) => !topic.attempted).map((topic) => topic.topic);

  return {
    total: questions.length,
    attempted,
    correct,
    score,
    topicBreakdown,
    weakTopics,
    untouchedTopics,
    misses
  };
}

function offlineMentor({ analysis }) {
  const weak = analysis.weakTopics.slice(0, 3);
  const missed = analysis.misses.slice(0, 2);
  const firstMove = weak.length ? `Revise ${weak[0]} first, then solve 10 focused PYQs from the same area.` : "Do one mixed revision block and keep the streak alive.";
  const skip = analysis.score >= 70 ? "Do not add new sources today. Consolidate and revise mistakes." : "Avoid broad current affairs scrolling until today's weak-topic block is done.";

  return {
    provider: "offline-rules",
    text: [
      `Today's priority: ${firstMove}`,
      `What to skip: ${skip}`,
      missed.length
        ? `Mistake pattern: ${missed.map((item) => `${item.topic}/${item.subtopic}`).join(", ")}. Write one-line why each option was wrong.`
        : "Mistake pattern: not enough attempted answers yet. Attempt a small set before changing strategy.",
      `Revision plan: 25 minutes concept review, 25 minutes PYQs, 10 minutes error log. Repeat tomorrow only for topics below 60%.`
    ].join("\n\n")
  };
}

async function callOllama(prompt) {
  const baseUrl = process.env.OLLAMA_URL || "http://127.0.0.1:11434";
  const model = process.env.OLLAMA_MODEL || "llama3.1";
  const response = await fetch(`${baseUrl}/api/generate`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ model, prompt, stream: false })
  });
  if (!response.ok) throw new Error(`Ollama failed: ${response.status}`);
  const data = await response.json();
  return { provider: `ollama:${model}`, text: data.response };
}

async function callGemini(prompt) {
  const model = process.env.GEMINI_MODEL || "gemini-1.5-flash";
  const response = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${process.env.GEMINI_API_KEY}`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ contents: [{ parts: [{ text: prompt }] }] })
  });
  if (!response.ok) throw new Error(`Gemini failed: ${response.status}`);
  const data = await response.json();
  return { provider: `gemini:${model}`, text: data.candidates?.[0]?.content?.parts?.[0]?.text || "No response text returned." };
}

async function callOpenRouter(prompt) {
  const model = process.env.OPENROUTER_MODEL || "google/gemini-2.0-flash-exp:free";
  const response = await fetch("https://openrouter.ai/api/v1/chat/completions", {
    method: "POST",
    headers: {
      "content-type": "application/json",
      authorization: `Bearer ${process.env.OPENROUTER_API_KEY}`,
      "http-referer": "http://localhost:5173",
      "x-title": "learnOS UPSC OS"
    },
    body: JSON.stringify({
      model,
      messages: [{ role: "user", content: prompt }]
    })
  });
  if (!response.ok) throw new Error(`OpenRouter failed: ${response.status}`);
  const data = await response.json();
  return { provider: `openrouter:${model}`, text: data.choices?.[0]?.message?.content || "No response text returned." };
}

async function getMentorAdvice(payload) {
  const prompt = [
    "You are an honest UPSC mentor. Be direct, practical, and focused on daily action.",
    "Do not sell courses. Tell the aspirant what to study, what to skip, and why.",
    `Attempt analytics JSON: ${JSON.stringify(payload.analysis)}`,
    `Student profile JSON: ${JSON.stringify(payload.profile || {})}`,
    "Return concise advice with: Priority, Skip, Revision, Test Strategy."
  ].join("\n\n");

  const failures = [];
  if (process.env.OLLAMA_URL || process.env.TRY_OLLAMA === "1") {
    try {
      return await callOllama(prompt);
    } catch (error) {
      failures.push(error.message);
    }
  }
  if (process.env.GEMINI_API_KEY) {
    try {
      return await callGemini(prompt);
    } catch (error) {
      failures.push(error.message);
    }
  }
  if (process.env.OPENROUTER_API_KEY) {
    try {
      return await callOpenRouter(prompt);
    } catch (error) {
      failures.push(error.message);
    }
  }

  return { ...offlineMentor(payload), failures };
}

async function routeApi(req, res, url) {
  if (url.pathname === "/api/questions" && req.method === "GET") {
    const questions = await loadQuestions();
    return sendJson(res, 200, {
      questions: filterQuestions(questions, url.searchParams),
      meta: {
        topics: [...new Set(questions.map((item) => item.topic))].sort(),
        years: [...new Set(questions.map((item) => item.year))].sort((a, b) => b - a),
        difficulties: [...new Set(questions.map((item) => item.difficulty))].sort()
      }
    });
  }

  if (url.pathname === "/api/attempt" && req.method === "POST") {
    const body = await readJsonBody(req);
    const questions = await loadQuestions();
    const selected = body.questionIds?.length ? questions.filter((item) => body.questionIds.includes(item.id)) : questions;
    return sendJson(res, 200, analyzeAttempt(selected, body.answers || {}));
  }

  if (url.pathname === "/api/mentor" && req.method === "POST") {
    const body = await readJsonBody(req);
    const advice = await getMentorAdvice(body);
    return sendJson(res, 200, advice);
  }

  return sendJson(res, 404, { error: "API route not found" });
}

async function serveStatic(req, res, url) {
  const requestedPath = url.pathname === "/" ? "/index.html" : decodeURIComponent(url.pathname);
  const filePath = path.normalize(path.join(PUBLIC_DIR, requestedPath));
  if (!filePath.startsWith(PUBLIC_DIR) || !existsSync(filePath)) {
    res.writeHead(404, { "content-type": "text/plain; charset=utf-8" });
    res.end("Not found");
    return;
  }
  const extension = path.extname(filePath);
  res.writeHead(200, { "content-type": mimeTypes[extension] || "application/octet-stream" });
  res.end(await readFile(filePath));
}

createServer(async (req, res) => {
  try {
    const url = new URL(req.url, `http://${req.headers.host}`);
    if (url.pathname.startsWith("/api/")) {
      await routeApi(req, res, url);
      return;
    }
    await serveStatic(req, res, url);
  } catch (error) {
    sendJson(res, 500, { error: error.message });
  }
}).listen(PORT, HOST, () => {
  console.log(`learnOS UPSC OS running at http://${HOST}:${PORT}`);
});
