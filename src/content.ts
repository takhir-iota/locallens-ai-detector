import { DEFAULT_SETTINGS, isLargeEnough, normalizeSettings, shouldBlur, type DetectionResult, type Settings } from "./core";
import type { AnalyzeResponse, PageStats, RuntimeRequest } from "./protocol";

interface ImageState {
  url: string;
  result?: DetectionResult;
  badge?: HTMLDivElement;
  pending: boolean;
}

let settings: Settings = DEFAULT_SETTINGS;
const states = new Map<HTMLImageElement, ImageState>();
let positionFrame = 0;
let reportTimer = 0;

function imageUrl(image: HTMLImageElement): string {
  return image.currentSrc || image.src;
}

function eligible(image: HTMLImageElement): boolean {
  const rect = image.getBoundingClientRect();
  const width = image.naturalWidth || rect.width;
  const height = image.naturalHeight || rect.height;
  return Boolean(imageUrl(image)) && isLargeEnough(width, height, settings.minDimension) && rect.width > 40 && rect.height > 40;
}

function ensureBadge(image: HTMLImageElement, state: ImageState): HTMLDivElement {
  if (state.badge?.isConnected) return state.badge;
  const badge = document.createElement("div");
  badge.className = "locallens-badge";
  badge.setAttribute("role", "status");
  document.documentElement.appendChild(badge);
  state.badge = badge;
  requestAnimationFrame(() => badge.classList.add("locallens-visible"));
  positionBadge(image, badge);
  return badge;
}

function positionBadge(image: HTMLImageElement, badge: HTMLDivElement): void {
  const rect = image.getBoundingClientRect();
  const hidden = !image.isConnected || rect.bottom < 0 || rect.top > innerHeight || rect.right < 0 || rect.left > innerWidth || rect.width < 40 || rect.height < 40;
  badge.style.display = hidden ? "none" : "flex";
  if (hidden) return;
  badge.style.left = `${Math.max(4, rect.left + scrollX + 7)}px`;
  badge.style.top = `${Math.max(4, rect.top + scrollY + 7)}px`;
}

function renderImage(image: HTMLImageElement, state: ImageState): void {
  image.classList.add("locallens-image");
  image.style.setProperty("--locallens-blur", `${settings.blurPx}px`);
  const blurred = Boolean(state.result && shouldBlur(state.result.aiConfidence, settings));
  image.classList.toggle("locallens-blurred", blurred);

  if (!settings.enabled || !settings.showBadges || !state.result) {
    state.badge?.remove();
    state.badge = undefined;
    return;
  }
  const score = Math.round(state.result.aiConfidence * 100);
  const badge = ensureBadge(image, state);
  badge.textContent = `AI ${score}%`;
  badge.dataset.verdict = blurred ? "ai" : "real";
  badge.title = `${score}% AI confidence · ${state.result.engine} · ${state.result.inferenceMs} ms`;
}

function getStats(): PageStats {
  let scanned = 0;
  let blurred = 0;
  let pending = 0;
  let engine: string | undefined;
  for (const [image, state] of states) {
    if (!image.isConnected) continue;
    if (state.result) {
      scanned += 1;
      engine = state.result.engine;
      if (shouldBlur(state.result.aiConfidence, settings)) blurred += 1;
    }
    if (state.pending) pending += 1;
  }
  return { scanned, blurred, pending, engine };
}

function reportStats(): void {
  clearTimeout(reportTimer);
  reportTimer = window.setTimeout(() => {
    void chrome.runtime.sendMessage<RuntimeRequest>({ type: "PAGE_STATS", stats: getStats() }).catch(() => undefined);
  }, 100);
}

async function analyzeImage(image: HTMLImageElement): Promise<void> {
  if (!settings.enabled || !eligible(image)) return;
  const url = imageUrl(image);
  const previous = states.get(image);
  if ((previous?.pending && previous.url === url) || (previous?.result && previous.url === url)) return;

  previous?.badge?.remove();
  const state: ImageState = { url, pending: true };
  states.set(image, state);
  reportStats();
  try {
    const response = await chrome.runtime.sendMessage<RuntimeRequest, AnalyzeResponse>({ type: "ANALYZE_IMAGE", url });
    if (states.get(image) !== state || imageUrl(image) !== url) return;
    if (response?.ok && response.result) {
      state.result = response.result;
      renderImage(image, state);
    } else {
      console.debug("LocalLens skipped image:", response?.error ?? "unknown inference error", url);
    }
  } catch (error) {
    console.debug("LocalLens could not analyze image:", error);
  } finally {
    state.pending = false;
    reportStats();
  }
}

const intersection = new IntersectionObserver((entries) => {
  for (const entry of entries) {
    if (entry.isIntersecting && entry.target instanceof HTMLImageElement) void analyzeImage(entry.target);
  }
}, { rootMargin: "500px 0px", threshold: 0.01 });

function observeImage(image: HTMLImageElement): void {
  if (image.dataset.locallensObserved === "1") return;
  image.dataset.locallensObserved = "1";
  intersection.observe(image);
  image.addEventListener("load", () => void analyzeImage(image), { passive: true });
}

function scan(root: ParentNode = document): void {
  root.querySelectorAll<HTMLImageElement>("img").forEach(observeImage);
}

function schedulePositions(): void {
  if (positionFrame) return;
  positionFrame = requestAnimationFrame(() => {
    positionFrame = 0;
    for (const [image, state] of states) if (state.badge) positionBadge(image, state.badge);
  });
}

function applySettings(next: Settings): void {
  settings = next;
  document.documentElement.dataset.locallensEnabled = String(settings.enabled);
  for (const [image, state] of states) renderImage(image, state);
  if (settings.enabled) {
    scan();
    document.querySelectorAll<HTMLImageElement>("img").forEach((image) => void analyzeImage(image));
  }
  reportStats();
}

const mutations = new MutationObserver((records) => {
  for (const record of records) {
    for (const node of record.addedNodes) {
      if (node instanceof HTMLImageElement) observeImage(node);
      else if (node instanceof Element) scan(node);
    }
    if (record.type === "attributes" && record.target instanceof HTMLImageElement) void analyzeImage(record.target);
  }
  schedulePositions();
});

chrome.storage.onChanged.addListener((changes, area) => {
  if (area === "local" && changes.settings?.newValue) applySettings(normalizeSettings(changes.settings.newValue as Partial<Settings>));
});

window.addEventListener("scroll", schedulePositions, { passive: true });
window.addEventListener("resize", schedulePositions, { passive: true });

void chrome.runtime.sendMessage<RuntimeRequest, Settings>({ type: "GET_SETTINGS" }).then((loaded) => {
  applySettings(normalizeSettings(loaded));
  scan();
  mutations.observe(document.documentElement, { childList: true, subtree: true, attributes: true, attributeFilter: ["src", "srcset"] });
});
