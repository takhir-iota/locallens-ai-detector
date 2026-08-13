import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { createServer } from "node:http";
import { copyFile, mkdir, mkdtemp, readFile, rm, stat, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const extensionPath = path.join(root, "dist");
const benchmarkPath = path.join(root, "benchmark.html");
const outputDir = path.join(root, "output", "playwright");
const runDir = path.join(outputDir, "run");
const reportPath = path.join(outputDir, "report.json");
const headless = process.env.HEADED !== "1";
const smoke = process.env.E2E_SMOKE === "1";
const timeout = Number(process.env.E2E_TIMEOUT_MS ?? 180_000);

const report = {
  schema: "locallens-e2e/v1",
  startedAt: new Date().toISOString(),
  status: "running",
  environment: { headless, smoke, offlineFreshInference: false },
  extension: {},
  metrics: {},
  checks: [],
  artifacts: {},
  error: null,
  diagnostics: { phase: "startup", console: [], pageErrors: [], requestFailures: [], crashes: [] },
};

let context;
let server;
let profileDir;
let galleryPage;
let popupPage;

function check(name, value, detail = {}) {
  assert.ok(value, `${name}: ${JSON.stringify(detail)}`);
  report.checks.push({ name, passed: true, ...detail });
}

function serializeConsole(message, source) {
  report.diagnostics.console.push({
    at: new Date().toISOString(),
    source,
    type: message.type(),
    text: message.text().slice(0, 2000),
  });
}

function instrumentPage(page, source) {
  page.on("console", (message) => serializeConsole(message, source));
  page.on("pageerror", (error) => report.diagnostics.pageErrors.push({ source, message: error.message, stack: error.stack }));
  page.on("requestfailed", (request) => report.diagnostics.requestFailures.push({ source, url: request.url(), error: request.failure()?.errorText }));
  page.on("crash", () => report.diagnostics.crashes.push({ source, at: new Date().toISOString() }));
}

function contentType(filename) {
  const extension = path.extname(filename).toLowerCase();
  return ({
    ".css": "text/css; charset=utf-8",
    ".html": "text/html; charset=utf-8",
    ".js": "text/javascript; charset=utf-8",
    ".json": "application/json; charset=utf-8",
    ".jpg": "image/jpeg",
    ".jpeg": "image/jpeg",
    ".png": "image/png",
    ".svg": "image/svg+xml",
    ".webp": "image/webp",
  })[extension] ?? "application/octet-stream";
}

async function startStaticServer() {
  server = createServer(async (request, response) => {
    try {
      const url = new URL(request.url ?? "/", "http://127.0.0.1");
      if (url.pathname === "/smoke.html") {
        const body = Buffer.from(`<!doctype html><html><head><meta charset="utf-8"><title>LocalLens smoke</title><style>body{margin:0;background:#eee}img{display:block;width:640px;height:640px;object-fit:cover;margin:80px auto}</style></head><body><img src="/benchmark/assets/frame-01.jpg" alt="Synthetic smoke fixture"></body></html>`);
        response.writeHead(200, { "content-type": "text/html; charset=utf-8", "content-length": body.byteLength });
        response.end(body);
        return;
      }
      const relative = decodeURIComponent(url.pathname === "/" ? "/benchmark.html" : url.pathname).replace(/^\/+/, "");
      const filename = path.resolve(root, relative);
      if (filename !== root && !filename.startsWith(`${root}${path.sep}`)) {
        response.writeHead(403).end("Forbidden");
        return;
      }
      const info = await stat(filename);
      if (!info.isFile()) throw new Error("Not a file");
      const body = await readFile(filename);
      response.writeHead(200, {
        "content-type": contentType(filename),
        "cache-control": "public, max-age=3600",
        "content-length": body.byteLength,
      });
      response.end(body);
    } catch {
      response.writeHead(404).end("Not found");
    }
  });
  await new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(0, "127.0.0.1", resolve);
  });
  const address = server.address();
  assert.ok(address && typeof address === "object");
  return `http://127.0.0.1:${address.port}/${smoke ? "smoke.html" : "benchmark.html"}`;
}

async function extensionIdFromContext() {
  let worker = context.serviceWorkers().find((candidate) => candidate.url().startsWith("chrome-extension://"));
  if (!worker) {
    worker = await context.waitForEvent("serviceworker", {
      predicate: (candidate) => candidate.url().startsWith("chrome-extension://"),
      timeout,
    });
  }
  worker.on("console", (message) => serializeConsole(message, "service-worker"));
  const extensionId = new URL(worker.url()).hostname;
  check("extension service worker started", /^[a-p]{32}$/.test(extensionId), { extensionId });
  return extensionId;
}

async function waitForGallery(page, minimumBadges = 2) {
  await page.locator(".locallens-badge").nth(minimumBadges - 1).waitFor({ state: "attached", timeout });
  await page.waitForFunction(
    (minimum) => document.querySelectorAll("img.locallens-image").length >= minimum,
    minimumBadges,
    { timeout },
  );
  return page.evaluate(() => ({
    badges: document.querySelectorAll(".locallens-badge").length,
    blurred: document.querySelectorAll("img.locallens-blurred").length,
    scanned: document.querySelectorAll("img.locallens-image").length,
    confidences: [...document.querySelectorAll(".locallens-badge")]
      .map((badge) => Number.parseInt(badge.textContent?.match(/\d+/)?.[0] ?? "0", 10)),
    inferenceMs: [...document.querySelectorAll(".locallens-badge")]
      .map((badge) => Number.parseInt(badge.getAttribute("title")?.match(/(\d+) ms/)?.[1] ?? "0", 10)),
    engines: [...new Set([...document.querySelectorAll(".locallens-badge")]
      .map((badge) => badge.getAttribute("title")?.split(" · ")?.[1])
      .filter(Boolean))],
  }));
}

async function waitForBlurCount(page, minimum) {
  await page.waitForFunction(
    (expected) => document.querySelectorAll("img.locallens-blurred").length >= expected,
    minimum,
    { timeout },
  );
  return page.locator("img.locallens-blurred").count();
}

async function waitForNearViewportAnalysis(page) {
  await page.waitForFunction(() => {
    const nearby = [...document.images].filter((image) => {
      const rect = image.getBoundingClientRect();
      const width = image.naturalWidth || rect.width;
      const height = image.naturalHeight || rect.height;
      return rect.bottom >= -500 && rect.top <= innerHeight + 500
        && rect.width > 40 && rect.height > 40
        && width >= 96 && height >= 96 && width * height >= 96 * 96 * 1.5;
    });
    return nearby.length > 0 && nearby.every((image) => image.classList.contains("locallens-image"));
  }, undefined, { timeout });
}

async function setThreshold(page, percent) {
  const slider = page.locator("#threshold");
  await slider.fill(String(percent));
  await page.waitForFunction(
    (expected) => document.querySelector("#threshold-value")?.textContent === `${expected}%`,
    percent,
  );
  await page.waitForFunction(
    async (expected) => (await chrome.storage.local.get("settings")).settings?.threshold === expected / 100,
    percent,
  );
}

async function transcodeToMp4(input, output) {
  return new Promise((resolve) => {
    const process = spawn("ffmpeg", [
      "-y", "-i", input,
      "-c:v", "libx264", "-preset", "fast", "-crf", "20",
      "-pix_fmt", "yuv420p", "-movflags", "+faststart", "-an", output,
    ], { stdio: ["ignore", "ignore", "pipe"] });
    let stderr = "";
    process.stderr.on("data", (chunk) => { stderr += chunk; });
    process.on("error", () => resolve(false));
    process.on("close", (code) => {
      if (code !== 0) report.checks.push({ name: "MP4 transcode", passed: false, detail: stderr.slice(-1200) });
      resolve(code === 0);
    });
  });
}

async function closeAndSaveVideo(page, name) {
  if (!page) return null;
  const video = page.video();
  await page.close().catch(() => undefined);
  if (!video) throw new Error(`Playwright did not produce a recording for ${name}.`);
  const raw = path.join(outputDir, `${name}.webm`);
  await video.saveAs(raw);
  const mp4 = path.join(outputDir, `${name}.mp4`);
  const transcoded = await transcodeToMp4(raw, mp4);
  if (!transcoded) throw new Error(`ffmpeg could not transcode ${name} to MP4.`);
  return mp4;
}

async function main() {
  await Promise.all([
    stat(path.join(extensionPath, "manifest.json")),
    stat(path.join(extensionPath, "model", "detector.onnx")),
    stat(benchmarkPath),
  ]);
  await mkdir(outputDir, { recursive: true });
  await rm(runDir, { recursive: true, force: true });
  await mkdir(runDir, { recursive: true });
  profileDir = await mkdtemp(path.join(tmpdir(), "locallens-e2e-"));
  const benchmarkUrl = await startStaticServer();

  context = await chromium.launchPersistentContext(profileDir, {
    channel: "chromium",
    headless,
    viewport: { width: 1440, height: 900 },
    recordVideo: { dir: runDir, size: { width: 1440, height: 900 } },
    args: [
      `--disable-extensions-except=${extensionPath}`,
      `--load-extension=${extensionPath}`,
      "--disable-component-update",
      "--no-first-run",
      "--no-default-browser-check",
    ],
  });
  context.setDefaultTimeout(timeout);
  context.setDefaultNavigationTimeout(timeout);
  context.on("page", (page) => instrumentPage(page, page.url().startsWith("chrome-extension://") ? "extension-page" : "browser-page"));

  const initialPages = context.pages();
  const prewarmPage = initialPages[0] ?? await context.newPage();
  instrumentPage(prewarmPage, "prewarm-page");
  await prewarmPage.goto(benchmarkUrl, { waitUntil: "domcontentloaded" });
  report.diagnostics.phase = "extension-service-worker";
  const extensionId = await extensionIdFromContext();
  report.extension = { id: extensionId, path: extensionPath };

  const offscreenProbe = await context.newPage();
  instrumentPage(offscreenProbe, "offscreen-probe");
  await offscreenProbe.goto(`chrome-extension://${extensionId}/offscreen.html`, { waitUntil: "domcontentloaded" });
  report.environment.capabilities = await offscreenProbe.evaluate(() => ({
    userAgent: navigator.userAgent,
    webgpu: Boolean(navigator.gpu),
    offscreenCanvas: typeof OffscreenCanvas !== "undefined",
    imageBitmap: typeof createImageBitmap === "function",
  }));
  await offscreenProbe.close();

  report.diagnostics.phase = "cold-local-inference";
  const coldStart = await waitForGallery(prewarmPage, smoke ? 1 : 2);
  check("content script and cold local model analyzed ordinary-page images", coldStart.badges >= (smoke ? 1 : 2), coldStart);
  check("default threshold visibly blurred at least one image", coldStart.blurred >= 1, coldStart);
  report.metrics.coldStart = coldStart;
  if (smoke) {
    await prewarmPage.screenshot({ path: path.join(outputDir, "smoke.png") });
    galleryPage = prewarmPage;
    report.status = "passed";
    return;
  }
  const prewarmVideo = prewarmPage.video();
  await prewarmPage.close();
  await prewarmVideo?.delete().catch(() => undefined);

  galleryPage = await context.newPage();
  instrumentPage(galleryPage, "gallery-page");
  report.diagnostics.phase = "warm-local-inference";
  await galleryPage.goto(benchmarkUrl, { waitUntil: "domcontentloaded" });
  const initial = await waitForGallery(galleryPage);
  check("warm local inference analyzed a fresh page", initial.badges >= 2, initial);
  report.metrics.default = initial;
  await galleryPage.screenshot({ path: path.join(outputDir, "gallery-default.png") });

  const cardsBeforeScroll = await galleryPage.locator("#gallery .card").count();
  for (const distance of [500, 650, 750]) {
    await galleryPage.mouse.wheel(0, distance);
    await galleryPage.waitForTimeout(550);
  }
  await galleryPage.locator("#sentinel").scrollIntoViewIfNeeded();
  await galleryPage.waitForFunction(
    (before) => document.querySelectorAll("#gallery .card").length > before,
    cardsBeforeScroll,
  );
  const cardsAfterScroll = await galleryPage.locator("#gallery .card").count();
  check("benchmark infinite scroll appends another batch", cardsAfterScroll > cardsBeforeScroll, { before: cardsBeforeScroll, after: cardsAfterScroll });
  await waitForNearViewportAnalysis(galleryPage);
  await galleryPage.screenshot({ path: path.join(outputDir, "gallery-scroll.png") });

  popupPage = await context.newPage();
  instrumentPage(popupPage, "popup-page");
  await popupPage.setViewportSize({ width: 420, height: 440 });
  await popupPage.goto(`chrome-extension://${extensionId}/popup.html`, { waitUntil: "domcontentloaded" });
  await popupPage.locator("#enabled").waitFor({ state: "attached" });
  check("popup starts enabled", await popupPage.locator("#enabled").isChecked());

  const baselineAfterScroll = await galleryPage.evaluate(() => {
    const cohort = [...document.querySelectorAll("img.locallens-image")];
    cohort.forEach((image) => { image.dataset.e2eThresholdCohort = "1"; });
    return cohort.filter((image) => image.classList.contains("locallens-blurred")).length;
  });
  await setThreshold(popupPage, 95);
  await galleryPage.bringToFront();
  await galleryPage.waitForTimeout(250);
  const strictBlurred = await galleryPage.locator('img[data-e2e-threshold-cohort="1"].locallens-blurred').count();
  check("strict threshold does not blur more images", strictBlurred <= baselineAfterScroll, { before: baselineAfterScroll, after: strictBlurred });
  const strictScores = await galleryPage.locator('.locallens-badge[data-verdict="ai"]').evaluateAll((badges) => (
    badges.map((badge) => Number.parseInt(badge.textContent?.match(/\d+/)?.[0] ?? "0", 10))
  ));
  check("95% threshold only marks scores at or above 95%", strictScores.every((score) => score >= 95), { scores: strictScores });
  report.metrics.thresholds = { at65: baselineAfterScroll, at95: strictBlurred };
  await galleryPage.screenshot({ path: path.join(outputDir, "gallery-threshold-95.png") });

  await popupPage.bringToFront();
  await setThreshold(popupPage, 50);
  await galleryPage.bringToFront();
  const coverageBlurred = await waitForBlurCount(galleryPage, 1);
  check("coverage threshold blurs images", coverageBlurred >= 1, { blurred: coverageBlurred });
  await galleryPage.screenshot({ path: path.join(outputDir, "gallery-threshold-50.png") });

  await popupPage.bringToFront();
  await popupPage.locator("label.switch").click();
  await galleryPage.bringToFront();
  await galleryPage.waitForFunction(() => document.querySelectorAll("img.locallens-blurred").length === 0);
  check("popup off switch removes blur", await galleryPage.locator("img.locallens-blurred").count() === 0);
  await galleryPage.screenshot({ path: path.join(outputDir, "gallery-disabled.png") });

  await popupPage.bringToFront();
  await popupPage.locator("label.switch").click();
  await galleryPage.bringToFront();
  const restored = await waitForGallery(galleryPage);
  check("popup on switch restores detection", restored.blurred >= 1, restored);

  await galleryPage.evaluate(async () => {
    const images = [...document.images];
    images.forEach((image) => { image.loading = "eager"; });
    await Promise.all(images.map((image) => image.decode().catch(() => undefined)));
  });
  await galleryPage.waitForFunction(
    () => [...document.images].every((image) => image.classList.contains("locallens-image")),
    undefined,
    { timeout },
  );
  const offlineSource = await galleryPage.evaluate(() => {
    const source = document.querySelector("img.loaded");
    if (!(source instanceof HTMLImageElement)) throw new Error("No loaded benchmark image for offline probe.");
    const canvas = document.createElement("canvas");
    canvas.width = source.naturalWidth;
    canvas.height = source.naturalHeight;
    const painter = canvas.getContext("2d");
    if (!painter) throw new Error("Canvas unavailable.");
    painter.drawImage(source, 0, 0);
    return canvas.toDataURL("image/jpeg", 0.81);
  });
  const badgesBeforeOffline = await galleryPage.locator(".locallens-badge").count();
  const offlineRequests = [];
  context.on("request", (request) => {
    if (/^https?:/i.test(request.url())) offlineRequests.push(request.url());
  });
  await context.setOffline(true);
  await galleryPage.evaluate((dataUrl) => {
    const figure = document.createElement("figure");
    figure.className = "card";
    figure.id = "offline-probe";
    figure.innerHTML = `<div class="card-media"><img alt="Offline inference probe"></div><figcaption><span>Offline proof</span><span>Fresh data URL</span></figcaption>`;
    const image = figure.querySelector("img");
    image.src = dataUrl;
    image.addEventListener("load", () => image.classList.add("loaded"), { once: true });
    document.querySelector("#gallery")?.prepend(figure);
    figure.scrollIntoView({ block: "center" });
  }, offlineSource);
  await galleryPage.locator(".locallens-badge").nth(badgesBeforeOffline).waitFor({ state: "visible", timeout });
  const offlineProbe = await galleryPage.locator("#offline-probe img").evaluate((image) => ({
    analyzed: image.classList.contains("locallens-image"),
    blurred: image.classList.contains("locallens-blurred"),
  }));
  check("fresh image analyzed with browser offline", offlineProbe.analyzed, offlineProbe);
  check("offline fresh inference made no HTTP request", offlineRequests.length === 0, { requests: offlineRequests });
  report.environment.offlineFreshInference = true;
  report.metrics.offlineProbe = offlineProbe;
  await galleryPage.screenshot({ path: path.join(outputDir, "gallery-offline.png") });
  await galleryPage.waitForTimeout(1300);

  await context.setOffline(false);
  await galleryPage.goto(`chrome-extension://${extensionId}/popup.html`, { waitUntil: "domcontentloaded" });
  await galleryPage.setViewportSize({ width: 420, height: 440 });
  await galleryPage.locator("#enabled").waitFor({ state: "attached" });
  await setThreshold(galleryPage, 65);
  await galleryPage.waitForTimeout(900);
  await galleryPage.locator("label.switch").click();
  await galleryPage.waitForTimeout(650);
  await galleryPage.locator("label.switch").click();
  await galleryPage.waitForTimeout(900);
  await galleryPage.screenshot({ path: path.join(outputDir, "popup.png") });

  report.diagnostics.phase = "complete";
  report.status = "passed";
}

try {
  await main();
} catch (error) {
  report.status = "failed";
  report.error = error instanceof Error ? { name: error.name, message: error.message, stack: error.stack } : { message: String(error) };
  process.exitCode = 1;
} finally {
  try {
    const popupVideo = await closeAndSaveVideo(popupPage, "popup-controls");
    const showcaseVideo = await closeAndSaveVideo(galleryPage, "showcase");
    if (popupVideo) report.artifacts.popupVideo = path.relative(root, popupVideo);
    if (showcaseVideo) report.artifacts.showcaseVideo = path.relative(root, showcaseVideo);
    if (report.status === "passed" && !smoke && (!popupVideo || !showcaseVideo)) throw new Error("Required MP4 recordings were not produced.");
  } catch (error) {
    report.checks.push({ name: "video save", passed: false, detail: String(error) });
    if (report.status === "passed" && !smoke) {
      report.status = "failed";
      process.exitCode = 1;
    }
  }
  await context?.close().catch(() => undefined);
  await new Promise((resolve) => server?.close(resolve) ?? resolve());
  if (profileDir) await rm(profileDir, { recursive: true, force: true }).catch(() => undefined);
  report.finishedAt = new Date().toISOString();
  report.artifacts = {
    ...report.artifacts,
    screenshots: [
      "smoke.png",
      "gallery-default.png",
      "gallery-scroll.png",
      "gallery-threshold-95.png",
      "gallery-threshold-50.png",
      "gallery-disabled.png",
      "gallery-offline.png",
      "popup.png",
    ].map((name) => path.relative(root, path.join(outputDir, name))),
    report: path.relative(root, reportPath),
  };
  await mkdir(outputDir, { recursive: true });
  await writeFile(reportPath, `${JSON.stringify(report, null, 2)}\n`);
  if (report.status === "passed") {
    await copyFile(reportPath, path.join(outputDir, "latest-report.json"));
    console.log(JSON.stringify(report, null, 2));
  } else {
    console.error(JSON.stringify(report, null, 2));
  }
}
