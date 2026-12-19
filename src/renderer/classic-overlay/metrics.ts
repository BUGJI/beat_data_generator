import { reactive } from "vue";

export const TIME_RULER_H = 20;
export const BEAT_RULER_H = 28;
export const RULER_H = TIME_RULER_H + BEAT_RULER_H;

export const BPM_LANE_H = 108;
export const MARKER_LANE_H = 36;
export const HEADER_W = 236;
export const TRACK_COLOR_ROW = 16;

export const SNAP_DIVISIONS = [1, 2, 4, 8, 16, 32] as const;
export const DEFAULT_DIV = 4;

export const MIN_PX_PER_SEC = 6;
export const MAX_PX_PER_SEC = 4000;

export interface CanvasColors {
  background: string;
  rulerTimeBg: string;
  rulerBeatBg: string;
  laneBpmBg: string;
  laneMarkerBg: string;
  laneMarkerAlt: string;
  gridBeat: string;
  gridBar: string;
  gridSub: string;
  rulerText: string;
  rulerTick: string;
  waveform: string;
  playhead: string;
  marker: string;
  markerDim: string;
  markerSelected: string;
  markerGhostOk: string;
  markerGhostBad: string;
  bpmPoint: string;
  bpmPointSelected: string;
  bpmSegmentText: string;
  bpmFaint: string;
  labelBg: string;
  barText: string;
  rowLine: string;
  laneLockedBg: string;
  loopFill: string;
  loopEdge: string;
}

/** Canvas palette. Reactive so a theme switch repaints without code changes:
 *  drawing reads `COLORS.x` every frame. See `theme.ts` for the active values. */
export const COLORS = reactive<CanvasColors>({
  background: "#0d0d0e",
  rulerTimeBg: "rgba(161,161,170,0.05)",
  rulerBeatBg: "rgba(161,161,170,0.09)",
  laneBpmBg: "#151516",
  laneMarkerBg: "#181819",
  laneMarkerAlt: "#1b1b1c",
  gridBeat: "rgba(161,161,170,0.10)",
  gridBar: "rgba(52,211,153,0.22)",
  gridSub: "rgba(161,161,170,0.05)",
  rulerText: "rgba(161,161,170,0.75)",
  rulerTick: "rgba(161,161,170,0.45)",
  waveform: "rgba(52,211,153,0.5)",
  playhead: "#fb7185",
  marker: "#38bdf8",
  markerDim: "#5f5f63",
  markerSelected: "#fbbf24",
  markerGhostOk: "rgba(251,191,36,0.5)",
  markerGhostBad: "rgba(251,113,133,0.75)",
  bpmPoint: "#f59e0b",
  bpmPointSelected: "#fff",
  bpmSegmentText: "rgba(245,158,11,0.85)",
  bpmFaint: "rgba(245,158,11,0.35)",
  labelBg: "rgba(16,16,17,0.92)",
  barText: "rgba(52,211,153,0.9)",
  rowLine: "rgba(161,161,170,0.08)",
  laneLockedBg: "rgba(161,161,170,0.10)",
  loopFill: "rgba(251,191,36,0.09)",
  loopEdge: "rgba(251,191,36,0.7)",
});

/** Monospace stack for canvas text (ruler labels, marker labels). Canvas cannot
 *  read CSS custom properties, so the DOM `--bdg-font-mono` stack is mirrored
 *  here; keep the two in sync. */
export const CANVAS_MONO =
  '"JetBrains Mono Variable", "Geist Mono", "Cascadia Mono", Consolas, monospace';

export const LANE_COLORS = [
  "#38bdf8",
  "#34d399",
  "#f472b6",
  "#a78bfa",
  "#fb923c",
  "#fbbf24",
  "#4ade80",
  "#22d3ee",
  "#e879f9",
  "#f87171",
];

export function nextColor(used: Iterable<string>): string {
  const set = new Set(used);
  return LANE_COLORS.find((c) => !set.has(c)) ?? "#94a3b8";
}
