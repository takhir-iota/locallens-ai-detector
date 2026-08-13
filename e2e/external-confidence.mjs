import assert from "node:assert/strict";
import { createServer } from "node:http";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { chromium } from "playwright";

const root = path.resolve(import.meta.dirname, "..");
const extensionPath = path.join(root, "dist");
const outputPath = path.join(root, "output", "external-gallery", "report.json");
const manifest = JSON.parse(await readFile(path.join(root, "output", "external-gallery", "manifest.json"), "utf8"));
const items = manifest.samples.map((sample, index) => `<figure data-id="${sample.id}" data-label="${sample.label}"><img src="${sample.url}" alt="External sample ${index + 1}"><figcaption>${String(index + 1).padStart(2, "0")}</figcaption></figure>`).join("");
const pageHtml = `<!doctype html><meta charset="utf-8"><title>External confidence set</title><style>body{font:12px system-ui;margin:20px;background:#eee}.grid{display:grid;grid-template-columns:repeat(4,1fr);gap:12px}figure{margin:0;background:white;padding:8px}img{display:block;width:100%;height:240px;object-fit:cover}figcaption{padding-top:6px}</style><main class="grid">${items}</main>`;

const server = createServer((request, response) => {
  if (request.url === "/favicon.ico") return response.writeHead(204).end();
  response.writeHead(200, { "content-type": "text/html; charset=utf-8" }).end(pageHtml);
});
await new Promise((resolve, reject) => { server.once("error", reject); server.listen(0, "127.0.0.1", resolve); });
const address = server.address();
assert.ok(address && typeof address === "object");
const profile = await mkdtemp(path.join(tmpdir(), "locallens-external-"));
const context = await chromium.launchPersistentContext(profile, {
  channel: "chromium",
  headless: true,
  viewport: { width: 1400, height: 900 },
  args: [`--disable-extensions-except=${extensionPath}`, `--load-extension=${extensionPath}`],
});

try {
  const page = context.pages()[0] ?? await context.newPage();
  await page.goto(`http://127.0.0.1:${address.port}`, { waitUntil: "domcontentloaded" });
  const height = await page.evaluate(() => document.documentElement.scrollHeight);
  for (let y = 0; y < height; y += 700) {
    await page.evaluate((nextY) => scrollTo(0, nextY), y);
    await page.waitForTimeout(250);
  }
  await page.waitForFunction(() => {
    const loaded = [...document.images].filter((image) => image.complete && image.naturalWidth > 0);
    return [...document.images].every((image) => image.complete)
      && loaded.length > 0
      && document.querySelectorAll(".locallens-badge").length === loaded.length;
  }, undefined, { timeout: 180_000 });
  await page.evaluate(() => scrollTo(0, 0));
  await page.waitForTimeout(250);
  const results = await page.evaluate(() => [...document.querySelectorAll("figure")].map((figure) => {
    const image = figure.querySelector("img");
    const rect = image.getBoundingClientRect();
    const badge = [...document.querySelectorAll(".locallens-badge")].find((candidate) => {
      const style = getComputedStyle(candidate);
      return Math.abs(Number.parseFloat(style.left) - (rect.left + scrollX + 7)) < 2 && Math.abs(Number.parseFloat(style.top) - (rect.top + scrollY + 7)) < 2;
    });
    return {
      id: figure.dataset.id,
      label: figure.dataset.label,
      aiScore: Number.parseInt(badge?.textContent?.match(/\d+/)?.[0] ?? "-1", 10),
      analyzed: image.classList.contains("locallens-image"),
      blurred: image.classList.contains("locallens-blurred"),
    };
  }));
  const valid = results.filter((result) => result.analyzed);
  const real = valid.filter((result) => result.label === "real");
  const ai = valid.filter((result) => result.label === "ai");
  const trueNegativeRate = real.filter((result) => !result.blurred).length / real.length;
  const truePositiveRate = ai.filter((result) => result.blurred).length / ai.length;
  const report = {
    createdAt: new Date().toISOString(),
    purpose: manifest.purpose,
    sources: manifest.sources,
    threshold: 0.65,
    counts: { total: valid.length, real: real.length, ai: ai.length },
    trueNegativeRate,
    truePositiveRate,
    balancedAccuracy: (trueNegativeRate + truePositiveRate) / 2,
    results,
  };
  await writeFile(outputPath, `${JSON.stringify(report, null, 2)}\n`);
  await page.screenshot({ path: path.join(root, "output", "external-gallery", "gallery.png"), fullPage: true });
  console.log(JSON.stringify(report, null, 2));
} finally {
  await context.close();
  await new Promise((resolve) => server.close(resolve));
  await rm(profile, { recursive: true, force: true });
}
