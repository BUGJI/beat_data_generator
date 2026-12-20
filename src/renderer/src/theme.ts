import { COLORS, type CanvasColors } from "./metrics";
import {
  buildCssVars,
  isLightColor,
  normalizeHex,
  rgba,
  RETIRED_PRESET_ALIASES,
  THEME_PRESETS,
  THEME_TOKEN_ORDER,
  type ThemeOverrides,
  type ThemeSpec,
} from "@shared/theme";

/**
 * Renderer-side theme helpers. The pure token spec now lives in
 * `@shared/theme` (also used by the main process and the welcome window); this
 * module re-exports it for existing imports and keeps the canvas palette and
 * DOM repaint here.
 */

export * from "@shared/theme";

// ---- shareable theme codes ----
//
// A theme is encoded as a tiny binary blob — version, preset index and a list
// of (token index, RGB) — then base64url'd. That keeps a full custom theme to
// a short, copy-pasteable string instead of dumping JSON.

/**
 * Preset ids in their original published order. Shareable theme codes store an
 * index into this list, so it must only ever grow at the end. Display order in
 * `THEME_PRESETS` is free to change.
 */
const THEME_CODE_PRESET_IDS = [
  "default",
  "midnight",
  "forest",
  "amber",
  "graphite",
  "light",
  "midnight-vivid",
  "forest-vivid",
  "amber-vivid",
  "graphite-vivid",
  "light-vivid",
  "deepspace-vivid",
];

const THEME_CODE_PREFIX = "BDG1-";
const THEME_CODE_VERSION = 1;
/** Sentinel preset index meaning "unknown preset, fall back to the default". */
const THEME_PRESET_UNKNOWN = 255;

function bytesToBase64Url(bytes: Uint8Array): string {
  let bin = "";
  for (const b of bytes) bin += String.fromCharCode(b);
  return btoa(bin).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function base64UrlToBytes(text: string): Uint8Array | null {
  try {
    const b64 = text.replace(/-/g, "+").replace(/_/g, "/");
    const pad = b64.length % 4 === 0 ? "" : "=".repeat(4 - (b64.length % 4));
    const bin = atob(b64 + pad);
    const out = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
    return out;
  } catch {
    return null;
  }
}

export interface DecodedTheme {
  presetId: string;
  overrides: ThemeOverrides;
}

/** Serialize a preset + overrides into a compact, copy-pasteable code. */
export function encodeTheme(
  presetId: string,
  overrides: ThemeOverrides | undefined,
): string {
  const codeId = RETIRED_PRESET_ALIASES[presetId] ?? presetId;
  const presetIdx = THEME_CODE_PRESET_IDS.indexOf(codeId);
  const bytes: number[] = [
    THEME_CODE_VERSION,
    presetIdx < 0 ? THEME_PRESET_UNKNOWN : presetIdx,
  ];
  const entries: Array<[number, string]> = [];
  if (overrides) {
    THEME_TOKEN_ORDER.forEach((token, idx) => {
      const raw = overrides[token];
      const hex = typeof raw === "string" ? normalizeHex(raw) : null;
      if (hex) entries.push([idx, hex]);
    });
  }
  bytes.push(Math.min(entries.length, 255));
  for (const [idx, hex] of entries.slice(0, 255)) {
    const n = parseInt(hex.slice(1), 16);
    bytes.push(idx, (n >> 16) & 255, (n >> 8) & 255, n & 255);
  }
  return THEME_CODE_PREFIX + bytesToBase64Url(Uint8Array.from(bytes));
}

/** Parse a theme code back into a preset id and overrides; null if invalid. */
export function decodeTheme(code: string): DecodedTheme | null {
  const trimmed = code.replace(/\s+/g, "");
  if (!trimmed.startsWith(THEME_CODE_PREFIX)) return null;
  const bytes = base64UrlToBytes(trimmed.slice(THEME_CODE_PREFIX.length));
  if (!bytes || bytes.length < 3 || bytes[0] !== THEME_CODE_VERSION) {
    return null;
  }
  const presetIdx = bytes[1]!;
  const codeId =
    presetIdx < THEME_CODE_PRESET_IDS.length
      ? THEME_CODE_PRESET_IDS[presetIdx]!
      : "default";
  const presetId = RETIRED_PRESET_ALIASES[codeId] ?? codeId;
  const count = bytes[2]!;
  if (bytes.length < 3 + count * 4) return null;
  const overrides: ThemeOverrides = {};
  for (let i = 0; i < count; i++) {
    const at = 3 + i * 4;
    const token = THEME_TOKEN_ORDER[bytes[at]!];
    if (!token) continue;
    const hex = `#${[bytes[at + 1]!, bytes[at + 2]!, bytes[at + 3]!]
      .map((c) => c.toString(16).padStart(2, "0"))
      .join("")}`;
    overrides[token] = hex;
  }
  return { presetId, overrides };
}

/** The canvas palette derived from a resolved spec. */
export function buildCanvasColors(spec: ThemeSpec): CanvasColors {
  return {
    background: spec.bg,
    rulerTimeBg: rgba(spec.neutral, 0.05),
    rulerBeatBg: rgba(spec.neutral, 0.09),
    laneBpmBg: spec.laneBpmBg,
    laneMarkerBg: spec.laneMarkerBg,
    laneMarkerAlt: spec.laneMarkerAlt,
    gridBeat: rgba(spec.neutral, 0.1),
    gridBar: rgba(spec.accent2, 0.22),
    gridSub: rgba(spec.neutral, 0.05),
    rulerText: rgba(spec.neutral, 0.75),
    rulerTick: rgba(spec.neutral, 0.45),
    waveform: rgba(spec.accent2, 0.5),
    playhead: spec.danger,
    marker: spec.accent,
    markerDim: spec.markerDim,
    markerSelected: spec.amber,
    markerGhostOk: rgba(spec.amber, 0.5),
    markerGhostBad: rgba(spec.danger, 0.75),
    bpmPoint: spec.bpm,
    bpmPointSelected: spec.bpmPointSelected,
    bpmSegmentText: rgba(spec.bpm, 0.85),
    bpmFaint: rgba(spec.bpm, 0.35),
    labelBg: rgba(spec.sunken, 0.92),
    barText: rgba(spec.accent2, 0.9),
    rowLine: rgba(spec.neutral, 0.08),
    laneLockedBg: rgba(spec.neutral, 0.1),
    loopFill: rgba(spec.amber, 0.09),
    loopEdge: rgba(spec.amber, 0.7),
  };
}

/** Dark base used by the liquid-glass skin. */
const GLASS_DARK_SURFACES = THEME_PRESETS.find((p) => p.id === "default")!.spec;

/** Liquid glass has its own default accent instead of inheriting the classic theme color. */
export const GLASS_ACCENT = "#0088ff";

/**
 * Liquid-glass chrome is dark-only (fixed dark wallpapers/highlights/WebGL
 * tint). A light preset would paint dark text tokens over that dark chrome and
 * leave panels unreadable, so pin the surface/text tokens to the dark base while
 * glass mode is active. By default glass also uses its own accent color; an
 * explicit user accent override is still preserved.
 */
export function glassThemeSpec(
  spec: ThemeSpec,
  options: { customAccent?: boolean } = {},
): ThemeSpec {
  if (!isLightColor(spec.bg) && options.customAccent) return spec;
  const base = GLASS_DARK_SURFACES;
  const out = isLightColor(spec.bg)
    ? {
        ...spec,
        bg: base.bg,
        panel: base.panel,
        raised: base.raised,
        sunken: base.sunken,
        menu: base.menu,
        text: base.text,
        textDim: base.textDim,
        neutral: base.neutral,
        laneBpmBg: base.laneBpmBg,
        laneMarkerBg: base.laneMarkerBg,
        laneMarkerAlt: base.laneMarkerAlt,
        markerDim: base.markerDim,
        bpmPointSelected: base.bpmPointSelected,
      }
    : { ...spec };
  if (!options.customAccent) out.accent = GLASS_ACCENT;
  return out;
}

/** Apply a resolved spec to the document + canvas palette. Session-persistent
 *  overrides are NOT stored here; this only paints the current theme. */
export function applyTheme(
  spec: ThemeSpec,
  options: { customAccent?: boolean } = {},
): void {
  const root = document.documentElement;
  const glass = root.getAttribute("data-bdg-theme") === "glass";
  const effective = glass ? glassThemeSpec(spec, options) : spec;
  for (const [name, value] of Object.entries(buildCssVars(effective))) {
    root.style.setProperty(name, value);
  }
  // Light themes use Element Plus's light base; dark themes keep the dark base.
  // Glass always keeps dark chrome regardless of the selected preset.
  root.classList.toggle("dark", glass || !isLightColor(effective.bg));
  Object.assign(COLORS, buildCanvasColors(effective));
  if (typeof window !== "undefined")
    window.dispatchEvent(new Event("bdg-appearance-changed"));
}
