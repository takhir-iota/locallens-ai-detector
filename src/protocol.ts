import type { DetectionResult, Settings } from "./core";

export type RuntimeRequest =
  | { type: "GET_SETTINGS" }
  | { type: "SET_SETTINGS"; patch: Partial<Settings> }
  | { type: "ANALYZE_IMAGE"; url: string }
  | { type: "OFFSCREEN_ANALYZE"; target: "offscreen"; url: string }
  | { type: "OFFSCREEN_STATUS"; target: "offscreen" }
  | { type: "PAGE_STATS"; stats: PageStats }
  | { type: "GET_ACTIVE_STATS" };

export interface PageStats {
  scanned: number;
  blurred: number;
  pending: number;
  engine?: string;
}

export interface AnalyzeResponse {
  ok: boolean;
  result?: DetectionResult;
  error?: string;
}
