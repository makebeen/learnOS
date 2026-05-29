import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";

const INDEX_URL = "https://upsc.gov.in/examinations/previous-question-papers?field_exam_name_value=Civil+Services+%28Preliminary%29+Examination";
const OUT_DIR = path.resolve("data/raw/upsc-prelims");

function absolutize(link) {
  return new URL(link.replaceAll("&amp;", "&"), INDEX_URL).toString();
}

async function main() {
  await mkdir(OUT_DIR, { recursive: true });
  const directUrls = (process.env.UPSC_PDF_URLS || "")
    .split(",")
    .map((url) => url.trim())
    .filter(Boolean);

  let pdfLinks = directUrls;
  if (!pdfLinks.length) {
    const page = await fetch(INDEX_URL).then((response) => {
      if (!response.ok) throw new Error(`Could not fetch UPSC index: ${response.status}`);
      return response.text();
    });

    pdfLinks = [...page.matchAll(/<a[^>]+href="([^"]+\.pdf[^"]*)"[^>]*>([\s\S]*?)<\/a>/gi)]
      .filter((match) => /general\s+studies|question\s+paper|civil\s+services/i.test(match[2].replace(/<[^>]+>/g, " ")))
      .map((match) => absolutize(match[1]))
      .filter((url, index, all) => all.indexOf(url) === index);
  }

  const manifest = [];
  for (const pdfUrl of pdfLinks) {
    const url = new URL(pdfUrl);
    const filename = path.basename(url.pathname).replace(/[^a-zA-Z0-9._-]/g, "_");
    const target = path.join(OUT_DIR, filename);
    const response = await fetch(pdfUrl);
    if (!response.ok) {
      manifest.push({ pdfUrl, status: response.status, saved: null });
      continue;
    }
    const bytes = Buffer.from(await response.arrayBuffer());
    await writeFile(target, bytes);
    manifest.push({ pdfUrl, status: response.status, saved: target, bytes: bytes.length });
    console.log(`saved ${filename}`);
  }

  await writeFile(path.join(OUT_DIR, "manifest.json"), JSON.stringify({
    source: INDEX_URL,
    fetchedAt: new Date().toISOString(),
    files: manifest
  }, null, 2));
  console.log(`manifest written with ${manifest.length} PDF links`);
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
