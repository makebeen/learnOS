import { mkdir, readFile, writeFile } from "node:fs/promises";
import { existsSync } from "node:fs";
import { spawn } from "node:child_process";
import path from "node:path";

const START_YEAR = Number(process.env.UPSC_START_YEAR || 2000);
const END_YEAR = Number(process.env.UPSC_END_YEAR || new Date().getFullYear());
const BASE_URL = "https://www.upsc.gov.in";
const SEARCH_URL = `${BASE_URL}/examinations/previous-question-papers?field_exam_name_value=civil+services+%28Preliminary%29`;
const ARCHIVE_URL = `${BASE_URL}/examinations/previous-question-papers/archives?field_exam_name_value=civil+services`;
const DATA_DIR = path.resolve("data/upsc");
const RAW_DIR = path.resolve("data/raw/upsc-prelims");
const RAW_REL_DIR = "data/raw/upsc-prelims";
const MANIFEST_PATH = path.join(DATA_DIR, "manifest.json");
const QUESTIONS_PATH = path.join(DATA_DIR, "questions.json");
const REPORT_PATH = path.join(DATA_DIR, "extraction-report.json");
const PYTHON = process.env.PYTHON || "/Users/abhilash/.cache/codex-runtimes/codex-primary-runtime/dependencies/python/bin/python3";

function examUrl(year) {
  return `${BASE_URL}/examinations/Civil%20Services%20%28Preliminary%29%20Examination%2C%20${year}`;
}

function legacyYearUrl(year) {
  return `${BASE_URL}/examinations/question-papers/question-papers-year-${year}`;
}

function paperCode(label) {
  return /(?:paper|p)[\s_-]*ii\b/i.test(label) ? "GS2" : "GS1";
}

function paperName(label) {
  return paperCode(label) === "GS2" ? "General Studies Paper II" : "General Studies Paper I";
}

function fileNameFor(paper) {
  const original = path.basename(new URL(paper.url).pathname).replace(/[^a-zA-Z0-9._-]/g, "_");
  return `${paper.year}-${paper.paperCode}-${original}`;
}

function localPathFor(year, code, url) {
  return `${RAW_REL_DIR}/${year}-${code}-${path.basename(new URL(url).pathname)}`;
}

async function fetchText(url) {
  const response = await fetch(url, {
    headers: {
      "user-agent": "Mozilla/5.0 learnOS UPSC data pipeline",
      accept: "text/html,application/xhtml+xml"
    }
  });
  if (!response.ok) throw new Error(`Fetch failed ${response.status}: ${url}`);
  return response.text();
}

async function fetchBytes(url) {
  const response = await fetch(url, {
    headers: {
      "user-agent": "Mozilla/5.0 learnOS UPSC data pipeline",
      accept: "application/pdf,*/*"
    }
  });
  if (!response.ok) throw new Error(`Download failed ${response.status}: ${url}`);
  return Buffer.from(await response.arrayBuffer());
}

function extractLinksFromHtml(html, fallbackYear = null, sourcePage = SEARCH_URL) {
  const papers = [];
  const groupRe = /Year:\s*(\d{4})[\s\S]*?(?=<div class="view-grouping"|$)/gi;
  let groupMatch;
  while ((groupMatch = groupRe.exec(html))) {
    papers.push(...extractAnchors(groupMatch[0], Number(groupMatch[1]), sourcePage));
  }
  if (!papers.length && fallbackYear) {
    papers.push(...extractAnchors(html, fallbackYear, sourcePage));
  }
  return papers;
}

function extractLegacyCivilPrelims(html, year, sourcePage) {
  const tables = [...html.matchAll(/<table[^>]*>[\s\S]*?<\/table>/gi)].map((match) => match[0]);
  return tables
    .filter((table) => /<caption>[\s\S]*Civil Services\s*\(Preliminary\)[\s\S]*<\/caption>/i.test(table))
    .flatMap((table) => {
      const captionYear = table.match(/<caption>[\s\S]*?(\d{4})[\s\S]*?<\/caption>/i)?.[1];
      return extractAnchors(table, year || Number(captionYear), sourcePage);
    })
    .filter((paper) => Number.isFinite(paper.year));
}

function extractAnchors(html, year, sourcePage) {
  const liBlocks = [...html.matchAll(/<li[^>]*>[\s\S]*?<\/li>/gi)].map((match) => match[0]);
  const tableRows = [...html.matchAll(/<tr[^>]*>[\s\S]*?<\/tr>/gi)].map((match) => match[0]);
  const blocks = [...liBlocks, ...tableRows];
  const papers = [];

  for (const block of blocks) {
    if (!/General Studies Paper/i.test(block)) continue;
    const anchors = [...block.matchAll(/<a[^>]+href="([^"]+\.pdf[^"]*)"[^>]*>([\s\S]*?)<\/a>/gi)];
    for (const match of anchors) {
      const url = new URL(match[1].replaceAll("&amp;", "&"), BASE_URL).toString();
      if (/ans(?:wer)?key|provans|cutoff|marks/i.test(url)) continue;
      const anchorText = match[2].replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim();
      const precedingText = block
        .slice(Math.max(0, match.index - 160), match.index)
        .replace(/<[^>]+>/g, " ")
        .replace(/\s+/g, " ")
        .trim();
      const labelMatch = `${anchorText} ${precedingText}`.match(/General Studies Paper\s*-?\s*(?:I|II)(?!I)/i);
      const label = labelMatch ? labelMatch[0].replace(/\s+/g, " ").trim() : anchorText;
      if (!/General Studies Paper\s*-?\s*(?:I|II)/i.test(label)) continue;
      const code = paperCode(label);
      papers.push({
        year,
        exam: "UPSC Civil Services Preliminary Examination",
        stage: "Prelims",
        paperCode: code,
        paperName: paperName(label),
        url,
        sourcePage,
        localPath: localPathFor(year, code, url)
      });
    }
  }

  return papers;
}

function dedupePapers(papers) {
  const seen = new Set();
  return papers
    .filter((paper) => {
      const key = `${paper.year}-${paper.paperCode}-${paper.url}`;
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    })
    .sort((a, b) => b.year - a.year || a.paperCode.localeCompare(b.paperCode));
}

async function discover() {
  await mkdir(DATA_DIR, { recursive: true });
  const papers = [];
  const failures = [];

  try {
    const listing = await fetchText(SEARCH_URL);
    papers.push(...extractLegacyCivilPrelims(listing, null, SEARCH_URL));
  } catch (error) {
    failures.push({ source: SEARCH_URL, error: error.message });
  }

  try {
    const archive = await fetchText(ARCHIVE_URL);
    papers.push(...extractLegacyCivilPrelims(archive, null, ARCHIVE_URL));
  } catch (error) {
    failures.push({ source: ARCHIVE_URL, error: error.message });
  }

  for (let year = END_YEAR; year >= START_YEAR; year -= 1) {
    const sourcePage = examUrl(year);
    try {
      const html = await fetchText(sourcePage);
      papers.push(...extractLinksFromHtml(html, year, sourcePage));
    } catch (error) {
      failures.push({ source: sourcePage, error: error.message });
    }

    const legacySourcePage = legacyYearUrl(year);
    try {
      const html = await fetchText(legacySourcePage);
      papers.push(...extractLegacyCivilPrelims(html, year, legacySourcePage));
    } catch (error) {
      failures.push({ source: legacySourcePage, error: error.message });
    }
  }

  const manifest = {
    version: "1.0.1",
    exam: "UPSC Civil Services Preliminary Examination",
    targetYears: { from: START_YEAR, to: END_YEAR },
    sourceStrategy: [
      "Official UPSC previous-question-papers listing",
      "Official UPSC previous-question-papers archive listing",
      "Official UPSC individual exam pages by year",
      "Official UPSC legacy question-papers-year archive pages"
    ],
    discoveredAt: new Date().toISOString(),
    paperCount: dedupePapers(papers).length,
    failures,
    papers: dedupePapers(papers)
  };
  await writeFile(MANIFEST_PATH, JSON.stringify(manifest, null, 2));
  console.log(`discovered ${manifest.paperCount} official paper PDFs`);
}

async function download() {
  const manifest = JSON.parse(await readFile(MANIFEST_PATH, "utf8"));
  await mkdir(RAW_DIR, { recursive: true });
  for (const paper of manifest.papers) {
    const target = paper.localPath || `${RAW_REL_DIR}/${fileNameFor(paper)}`;
    if (existsSync(target)) {
      console.log(`exists ${path.basename(target)}`);
      continue;
    }
    const bytes = await fetchBytes(paper.url);
    await writeFile(target, bytes);
    paper.localPath = target;
    paper.bytes = bytes.length;
    console.log(`saved ${path.basename(target)}`);
  }
  await writeFile(MANIFEST_PATH, JSON.stringify(manifest, null, 2));
}

async function extract() {
  await new Promise((resolve, reject) => {
    const child = spawn(PYTHON, [
      "scripts/upsc_extract_pdf.py",
      "--manifest",
      MANIFEST_PATH,
      "--out",
      QUESTIONS_PATH,
      "--report",
      REPORT_PATH
    ], { stdio: "inherit" });
    child.on("exit", (code) => code === 0 ? resolve() : reject(new Error(`extract exited ${code}`)));
    child.on("error", reject);
  });
  const questions = JSON.parse(await readFile(QUESTIONS_PATH, "utf8"));
  const report = JSON.parse(await readFile(REPORT_PATH, "utf8"));
  const parsedPapers = report.filter((paper) => paper.status === "parsed").length;
  const needsOcr = report.filter((paper) => paper.status === "needs_ocr").length;
  console.log(`extracted ${questions.length} questions from ${parsedPapers} papers; ${needsOcr} papers need OCR`);
}

const command = process.argv[2] || "pipeline";
if (command === "discover") await discover();
else if (command === "download") await download();
else if (command === "extract") await extract();
else if (command === "pipeline") {
  await discover();
  await download();
  await extract();
} else {
  throw new Error(`Unknown command: ${command}`);
}
