export interface Settings {
  enabled: boolean;
  threshold: number;
  blurPx: number;
  minDimension: number;
  showBadges: boolean;
}

export interface DetectionResult {
  aiConfidence: number;
  realConfidence: number;
  rawRealProbability: number;
  inferenceMs: number;
  engine: string;
}

export const DEFAULT_SETTINGS: Settings = {
  enabled: true,
  threshold: 0.65,
  blurPx: 20,
  minDimension: 96,
  showBadges: true,
};

// Published for the pinned model at its independently held-out operating point.
export const MODEL_AI_THRESHOLD = 0.5;
export const DEFAULT_AI_CONFIDENCE_THRESHOLD = 0.65;

export function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

export function sigmoid(value: number): number {
  if (value >= 0) {
    const z = Math.exp(-value);
    return 1 / (1 + z);
  }
  const z = Math.exp(value);
  return z / (1 + z);
}

export function calibrateAiConfidence(rawAiProbability: number): number {
  const pAi = clamp(rawAiProbability, 0, 1);
  if (pAi >= MODEL_AI_THRESHOLD) {
    return DEFAULT_AI_CONFIDENCE_THRESHOLD
      + (1 - DEFAULT_AI_CONFIDENCE_THRESHOLD) * ((pAi - MODEL_AI_THRESHOLD) / (1 - MODEL_AI_THRESHOLD));
  }
  return DEFAULT_AI_CONFIDENCE_THRESHOLD * (pAi / MODEL_AI_THRESHOLD);
}

export function probabilitiesFromLogits(realLogit: number, aiLogit: number): Pick<DetectionResult, "aiConfidence" | "realConfidence" | "rawRealProbability"> {
  const rawAiProbability = sigmoid(aiLogit - realLogit);
  const rawRealProbability = 1 - rawAiProbability;
  const aiConfidence = clamp(calibrateAiConfidence(rawAiProbability), 0, 1);
  return { rawRealProbability, aiConfidence, realConfidence: 1 - aiConfidence };
}

export function shouldBlur(aiConfidence: number, settings: Settings): boolean {
  return settings.enabled && aiConfidence >= settings.threshold;
}

export function normalizeSettings(value: Partial<Settings> | undefined): Settings {
  return {
    enabled: typeof value?.enabled === "boolean" ? value.enabled : DEFAULT_SETTINGS.enabled,
    threshold: clamp(Number(value?.threshold ?? DEFAULT_SETTINGS.threshold), 0.5, 0.95),
    blurPx: clamp(Number(value?.blurPx ?? DEFAULT_SETTINGS.blurPx), 8, 40),
    minDimension: clamp(Number(value?.minDimension ?? DEFAULT_SETTINGS.minDimension), 48, 512),
    showBadges: typeof value?.showBadges === "boolean" ? value.showBadges : DEFAULT_SETTINGS.showBadges,
  };
}

export function isLargeEnough(width: number, height: number, minDimension: number): boolean {
  return width >= minDimension && height >= minDimension && width * height >= minDimension * minDimension * 1.5;
}
