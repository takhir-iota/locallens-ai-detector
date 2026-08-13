import { describe, expect, it } from "vitest";
import { DEFAULT_SETTINGS, MODEL_AI_THRESHOLD, calibrateAiConfidence, isLargeEnough, normalizeSettings, probabilitiesFromLogits, shouldBlur, sigmoid } from "../src/core";

describe("confidence calibration", () => {
  it("computes stable sigmoid values", () => {
    expect(sigmoid(0)).toBe(0.5);
    expect(sigmoid(1000)).toBe(1);
    expect(sigmoid(-1000)).toBe(0);
  });

  it("maps a real logit to complementary display confidences", () => {
    const result = probabilitiesFromLogits(0, 0);
    expect(result.rawRealProbability).toBe(0.5);
    expect(result.realConfidence + result.aiConfidence).toBeCloseTo(1, 12);
  });

  it("maps the published fake boundary to the bounty's 65% default", () => {
    expect(calibrateAiConfidence(MODEL_AI_THRESHOLD)).toBeCloseTo(0.65, 12);
    expect(calibrateAiConfidence(0)).toBe(0);
    expect(calibrateAiConfidence(1)).toBe(1);
    expect(calibrateAiConfidence(0.75)).toBeGreaterThan(0.65);
    expect(calibrateAiConfidence(0.25)).toBeLessThan(0.65);
  });
});

describe("settings and decisions", () => {
  it("uses a 65% AI-confidence threshold by default", () => {
    expect(shouldBlur(0.649, DEFAULT_SETTINGS)).toBe(false);
    expect(shouldBlur(0.65, DEFAULT_SETTINGS)).toBe(true);
  });

  it("never blurs while disabled", () => {
    expect(shouldBlur(1, { ...DEFAULT_SETTINGS, enabled: false })).toBe(false);
  });

  it("clamps hostile or corrupt stored values", () => {
    const normalized = normalizeSettings({ threshold: 12, blurPx: -5, minDimension: 9000 });
    expect(normalized.threshold).toBe(0.95);
    expect(normalized.blurPx).toBe(8);
    expect(normalized.minDimension).toBe(512);
  });

  it("skips tiny layout assets", () => {
    expect(isLargeEnough(32, 32, 96)).toBe(false);
    expect(isLargeEnough(192, 192, 96)).toBe(true);
  });
});
