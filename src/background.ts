import { DEFAULT_SETTINGS, normalizeSettings, type DetectionResult, type Settings } from "./core";
import type { AnalyzeResponse, PageStats, RuntimeRequest } from "./protocol";

const OFFSCREEN_URL = "offscreen.html";
const resultCache = new Map<string, DetectionResult>();
const inFlight = new Map<string, Promise<AnalyzeResponse>>();
const pageStats = new Map<number, PageStats>();
let creatingOffscreen: Promise<void> | undefined;

async function getSettings(): Promise<Settings> {
  const stored = await chrome.storage.local.get("settings");
  return normalizeSettings(stored.settings as Partial<Settings> | undefined);
}

async function setSettings(patch: Partial<Settings>): Promise<Settings> {
  const settings = normalizeSettings({ ...(await getSettings()), ...patch });
  await chrome.storage.local.set({ settings });
  return settings;
}

async function hasOffscreenDocument(): Promise<boolean> {
  if (!chrome.runtime.getContexts) return false;
  const contexts = await chrome.runtime.getContexts({
    contextTypes: [chrome.runtime.ContextType.OFFSCREEN_DOCUMENT],
    documentUrls: [chrome.runtime.getURL(OFFSCREEN_URL)],
  });
  return contexts.length > 0;
}

async function ensureOffscreenDocument(): Promise<void> {
  if (await hasOffscreenDocument()) return;
  if (!creatingOffscreen) {
    creatingOffscreen = chrome.offscreen.createDocument({
      url: OFFSCREEN_URL,
      reasons: [chrome.offscreen.Reason.WORKERS],
      justification: "Run private ONNX image inference with WebGPU/Wasm outside the page context.",
    }).finally(() => { creatingOffscreen = undefined; });
  }
  await creatingOffscreen;
}

function cacheResult(url: string, result: DetectionResult): void {
  resultCache.set(url, result);
  if (resultCache.size > 750) {
    const oldest = resultCache.keys().next().value as string | undefined;
    if (oldest) resultCache.delete(oldest);
  }
}

async function analyzeImage(url: string): Promise<AnalyzeResponse> {
  const cached = resultCache.get(url);
  if (cached) return { ok: true, result: cached };
  const existing = inFlight.get(url);
  if (existing) return existing;

  const job = (async () => {
    await ensureOffscreenDocument();
    const response = await chrome.runtime.sendMessage<RuntimeRequest, AnalyzeResponse>({
      type: "OFFSCREEN_ANALYZE",
      target: "offscreen",
      url,
    });
    if (response?.ok && response.result) cacheResult(url, response.result);
    return response ?? { ok: false, error: "Inference document did not respond." };
  })().catch((error: unknown) => ({
    ok: false,
    error: error instanceof Error ? error.message : String(error),
  })).finally(() => inFlight.delete(url));

  inFlight.set(url, job);
  return job;
}

chrome.runtime.onInstalled.addListener(async () => {
  const stored = await chrome.storage.local.get("settings");
  if (!stored.settings) await chrome.storage.local.set({ settings: DEFAULT_SETTINGS });
});

chrome.runtime.onMessage.addListener((message: RuntimeRequest, sender, sendResponse) => {
  if (!message || ("target" in message && message.target === "offscreen")) return false;

  if (message.type === "GET_SETTINGS") {
    getSettings().then(sendResponse);
    return true;
  }
  if (message.type === "SET_SETTINGS") {
    setSettings(message.patch).then(sendResponse);
    return true;
  }
  if (message.type === "ANALYZE_IMAGE") {
    analyzeImage(message.url).then(sendResponse);
    return true;
  }
  if (message.type === "PAGE_STATS") {
    if (sender.tab?.id != null) pageStats.set(sender.tab.id, message.stats);
    sendResponse({ ok: true });
    return false;
  }
  if (message.type === "GET_ACTIVE_STATS") {
    void chrome.tabs.query({ active: true, currentWindow: true }).then(([tab]) => {
      sendResponse(tab?.id != null ? pageStats.get(tab.id) ?? { scanned: 0, blurred: 0, pending: 0 } : { scanned: 0, blurred: 0, pending: 0 });
    });
    return true;
  }
  return false;
});
