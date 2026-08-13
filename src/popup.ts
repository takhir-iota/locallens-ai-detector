import { normalizeSettings, type Settings } from "./core";
import type { PageStats, RuntimeRequest } from "./protocol";

const enabled = document.querySelector<HTMLInputElement>("#enabled")!;
const threshold = document.querySelector<HTMLInputElement>("#threshold")!;
const thresholdValue = document.querySelector<HTMLOutputElement>("#threshold-value")!;
const scanned = document.querySelector<HTMLElement>("#scanned")!;
const blurred = document.querySelector<HTMLElement>("#blurred")!;
const engine = document.querySelector<HTMLElement>("#engine")!;

function renderSettings(settings: Settings): void {
  enabled.checked = settings.enabled;
  threshold.value = String(Math.round(settings.threshold * 100));
  thresholdValue.value = `${threshold.value}%`;
  threshold.style.setProperty("--threshold-position", `${((Number(threshold.value) - 50) / 45) * 100}%`);
  document.body.classList.toggle("disabled", !settings.enabled);
}

async function save(patch: Partial<Settings>): Promise<void> {
  const settings = await chrome.runtime.sendMessage<RuntimeRequest, Settings>({ type: "SET_SETTINGS", patch });
  renderSettings(normalizeSettings(settings));
  window.setTimeout(refreshStats, 120);
}

async function refreshStats(): Promise<void> {
  const stats = await chrome.runtime.sendMessage<RuntimeRequest, PageStats>({ type: "GET_ACTIVE_STATS" });
  scanned.textContent = String(stats?.scanned ?? 0);
  blurred.textContent = String(stats?.blurred ?? 0);
  engine.textContent = stats?.pending ? `Analyzing ${stats.pending}` : (stats?.engine ?? "Local engine");
}

enabled.addEventListener("change", () => void save({ enabled: enabled.checked }));
threshold.addEventListener("input", () => {
  thresholdValue.value = `${threshold.value}%`;
  threshold.style.setProperty("--threshold-position", `${((Number(threshold.value) - 50) / 45) * 100}%`);
});
threshold.addEventListener("change", () => void save({ threshold: Number(threshold.value) / 100 }));

void chrome.runtime.sendMessage<RuntimeRequest, Settings>({ type: "GET_SETTINGS" }).then((settings) => renderSettings(normalizeSettings(settings)));
void refreshStats();
