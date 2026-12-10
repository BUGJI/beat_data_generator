import { COLORS, type CanvasColors } from "./metrics";

/**
 * Theme system.
 *
 * A theme is a small set of semantic tokens (`ThemeSpec`). Presets are complete
 * token sets; the user's custom edits are stored as a partial override on top of
 * the chosen preset. From the resolved spec we derive two things at once:
 *   - CSS custom properties on :root (DOM / scoped styles / Element Plus)
 *   - the canvas `COLORS` palette used by the timeline renderer
 *
 * All the translucent greys/accent tints used across the UI are expressed in CSS
 * as `rgb(var(--bdg-*-rgb) / <alpha>)`, so a preset only has to change the base
 * tokens and every derived shade follows automatically.
 */

export interface ThemeSpec {
  // surfaces
  bg: string;
  panel: string;
  raised: string;
  sunken: string;
  menu: string;
  // text
  text: string;
  textDim: string;
  /** neutral overlay base (borders, grid, faint tints). */
  neutral: string;
  // brand / semantic
  accent: string;
  accent2: string;
  danger: string;
  amber: string;
  bpm: string;
  // canvas specifics
  laneBpmBg: string;
  laneMarkerBg: string;
  laneMarkerAlt: string;
  markerDim: string;
  bpmPointSelected: string;
}

export type ThemeOverrides = Partial<ThemeSpec>;

export interface ThemePreset {
  id: string;
  /** i18n key suffix under `settings.theme.presets`. */
  name: string;
  spec: ThemeSpec;
}

const DEFAULT_SPEC: ThemeSpec = {
  bg: "#0d0d0e",
  panel: "#161617",
  raised: "#1f1f21",
  sunken: "#101011",
  menu: "#222224",
  text: "#f5f5f5",
  textDim: "#a1a1aa",
  neutral: "#a1a1aa",
  accent: "#38bdf8",
  accent2: "#34d399",
  danger: "#fb7185",
  amber: "#fbbf24",
  bpm: "#f59e0b",
  laneBpmBg: "#151516",
  laneMarkerBg: "#181819",
  laneMarkerAlt: "#1b1b1c",
  markerDim: "#5f5f63",
  bpmPointSelected: "#ffffff",
};

export const THEME_PRESETS: ThemePreset[] = [
  { id: "default", name: "default", spec: DEFAULT_SPEC },
  {
    id: "midnight",
    name: "midnight",
    spec: {
      bg: "#0a0a0b",
      panel: "#121213",
      raised: "#19191b",
      sunken: "#0c0c0d",
      menu: "#1e1e20",
      text: "#f5f5f5",
      textDim: "#a1a1aa",
      neutral: "#a1a1aa",
      accent: "#a78bfa",
      accent2: "#7f8ea3",
      danger: "#fb7185",
      amber: "#fbbf24",
      bpm: "#f59e0b",
      laneBpmBg: "#111112",
      laneMarkerBg: "#141415",
      laneMarkerAlt: "#171718",
      markerDim: "#55555a",
      bpmPointSelected: "#ffffff",
    },
  },
  {
    id: "forest",
    name: "forest",
    spec: {
      bg: "#0b1210",
      panel: "#121b18",
      raised: "#17211d",
      sunken: "#0e1512",
      menu: "#182420",
      text: "#e4efe9",
      textDim: "#8aa398",
      neutral: "#8fb3a3",
      accent: "#34d399",
      accent2: "#22d3ee",
      danger: "#f87171",
      amber: "#fbbf24",
      bpm: "#f59e0b",
      laneBpmBg: "#111a17",
      laneMarkerBg: "#141d1a",
      laneMarkerAlt: "#17211d",
      markerDim: "#5c6f67",
      bpmPointSelected: "#ffffff",
    },
  },
  {
    id: "amber",
    name: "amber",
    spec: {
      bg: "#14100b",
      panel: "#1e1811",
      raised: "#262017",
      sunken: "#17120c",
      menu: "#282018",
      text: "#f3ece1",
      textDim: "#b09a80",
      neutral: "#c0a98c",
      accent: "#fb923c",
      accent2: "#fbbf24",
      danger: "#f87171",
      amber: "#fbbf24",
      bpm: "#f59e0b",
      laneBpmBg: "#1c1610",
      laneMarkerBg: "#201a12",
      laneMarkerAlt: "#241d14",
      markerDim: "#7a6a55",
      bpmPointSelected: "#ffffff",
    },
  },
  {
    id: "graphite",
    name: "graphite",
    spec: {
      bg: "#101112",
      panel: "#191b1d",
      raised: "#202326",
      sunken: "#131415",
      menu: "#232629",
      text: "#e8eaec",
      textDim: "#9aa1a8",
      neutral: "#a3abb3",
      accent: "#9ca3af",
      accent2: "#60a5fa",
      danger: "#f87171",
      amber: "#fbbf24",
      bpm: "#f59e0b",
      laneBpmBg: "#17191b",
      laneMarkerBg: "#1b1e20",
      laneMarkerAlt: "#1f2225",
      markerDim: "#6b7178",
      bpmPointSelected: "#ffffff",
    },
  },
  {
    id: "light",
    name: "light",
    spec: {
      bg: "#f4f6f9",
      panel: "#ffffff",
      raised: "#eef1f6",
      sunken: "#e6eaf1",
      menu: "#ffffff",
      text: "#1f2733",
      textDim: "#5b6675",
      neutral: "#64748b",
      accent: "#2563eb",
      accent2: "#059669",
      danger: "#dc2626",
      amber: "#d97706",
      bpm: "#d97706",
      laneBpmBg: "#eef2f8",
      laneMarkerBg: "#f5f7fa",
      laneMarkerAlt: "#eef1f6",
      markerDim: "#94a3b8",
      bpmPointSelected: "#1f2733",
    },
  },
];

export const THEME_TOKEN_ORDER: (keyof ThemeSpec)[] = [
  "bg",
  "panel",
  "raised",
  "sunken",
  "menu",
  "text",
  "textDim",
  "neutral",
  "accent",
  "accent2",
  "danger",
  "amber",
  "bpm",
  "laneBpmBg",
  "laneMarkerBg",
  "laneMarkerAlt",
  "markerDim",
  "bpmPointSelected",
];

function normalizeHex(hex: string): string | null {
  const m = /^#?([0-9a-fA-F]{3}|[0-9a-fA-F]{6})$/.exec(hex.trim());
  if (!m) return null;
  let h = m[1] as string;
  if (h.length === 3)
    h = h
      .split("")
      .map((c) => c + c)
      .join("");
  return `#${h.toLowerCase()}`;
}

export interface Rgb {
  r: number;
  g: number;
  b: number;
}

/** Hex color → 0-255 components; falls back to the neutral slate when invalid. */
export function hexToRgb(hex: string): Rgb {
  const h = normalizeHex(hex);
  const n = h ? parseInt(h.slice(1), 16) : 0x94a3b8;
  return { r: (n >> 16) & 255, g: (n >> 8) & 255, b: n & 255 };
}

/** "148 163 184" — space separated RGB, for `rgb(var(--x) / a)`. */
export function rgbTriple(hex: string): string {
  const { r, g, b } = hexToRgb(hex);
  return `${r} ${g} ${b}`;
}

function rgba(hex: string, alpha: number): string {
  return `rgba(${rgbTriple(hex).replace(/ /g, ",")}, ${alpha})`;
}

/** Rough relative luminance test used to flip the Element Plus light/dark base. */
export function isLightColor(hex: string): boolean {
  const h = normalizeHex(hex);
  if (!h) return false;
  const n = parseInt(h.slice(1), 16);
  const lum =
    (0.2126 * ((n >> 16) & 255) +
      0.7152 * ((n >> 8) & 255) +
      0.0722 * (n & 255)) /
    255;
  return lum > 0.5;
}

export function presetById(id: string): ThemePreset | undefined {
  return THEME_PRESETS.find((p) => p.id === id);
}

/** WCAG relative luminance of a hex color, 0 (black) → 1 (white). */
function relativeLuminance(hex: string): number {
  const h = normalizeHex(hex);
  if (!h) return 0;
  const n = parseInt(h.slice(1), 16);
  const channel = (c: number): number => {
    const x = c / 255;
    return x <= 0.03928 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4;
  };
  return (
    0.2126 * channel((n >> 16) & 255) +
    0.7152 * channel((n >> 8) & 255) +
    0.0722 * channel(n & 255)
  );
}

/** WCAG contrast ratio between two hex colors (1 → 21). */
export function contrastRatio(a: string, b: string): number {
  const la = relativeLuminance(a);
  const lb = relativeLuminance(b);
  return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05);
}

/** Below this ratio, text starts to be hard to read (WCAG AA normal text). */
export const CONTRAST_WARN = 4.5;

export interface ContrastIssue {
  fg: keyof ThemeSpec;
  bg: keyof ThemeSpec;
  ratio: number;
}

/** Token pairs whose contrast matters for readability. */
const CONTRAST_PAIRS: Array<[keyof ThemeSpec, keyof ThemeSpec]> = [
  ["text", "bg"],
  ["text", "panel"],
  ["textDim", "panel"],
  ["textDim", "bg"],
  ["accent", "panel"],
  ["accent2", "panel"],
  ["danger", "panel"],
  ["amber", "panel"],
  ["bpm", "panel"],
  ["bpmPointSelected", "laneBpmBg"],
];

/** Foreground/background pairs in `spec` that fall below `CONTRAST_WARN`. */
export function themeContrastIssues(spec: ThemeSpec): ContrastIssue[] {
  const issues: ContrastIssue[] = [];
  for (const [fg, bg] of CONTRAST_PAIRS) {
    const ratio = contrastRatio(spec[fg], spec[bg]);
    if (ratio < CONTRAST_WARN) issues.push({ fg, bg, ratio });
  }
  return issues;
}

// ---- shareable theme codes ----
//
// A theme is encoded as a tiny binary blob — version, preset index and a list
// of (token index, RGB) — then base64url'd. That keeps a full custom theme to
// a short, copy-pasteable string instead of dumping JSON.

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
  const presetIdx = THEME_PRESETS.findIndex((p) => p.id === presetId);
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
  const presetId =
    presetIdx < THEME_PRESETS.length ? THEME_PRESETS[presetIdx]!.id : "default";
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

/** Resolve a preset + user overrides into a complete spec (overrides win). */
export function resolveTheme(
  presetId: string,
  overrides: ThemeOverrides | undefined,
): ThemeSpec {
  const preset = presetById(presetId) ?? THEME_PRESETS[0]!;
  const spec: ThemeSpec = { ...preset.spec };
  if (overrides) {
    for (const key of THEME_TOKEN_ORDER) {
      const v = overrides[key];
      if (typeof v === "string" && normalizeHex(v)) spec[key] = v;
    }
  }
  return spec;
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

/** CSS custom properties for a resolved spec (DOM + canvas). */
export function buildCssVars(spec: ThemeSpec): Record<string, string> {
  return {
    "--bdg-bg": spec.bg,
    // Panel surfaces honor the Appearance "surface opacity" preference: the
    // alpha comes from `--bdg-panel-alpha` (set by applyUiPreferences), so the
    // theme only has to supply the RGB triple.
    "--bdg-bg-panel": "rgb(var(--bdg-panel-rgb) / var(--bdg-panel-alpha, 1))",
    "--bdg-bg-raised": spec.raised,
    "--bdg-bg-sunken": spec.sunken,
    "--bdg-menu": spec.menu,
    // Structural separators stay at 8% so panels read as surfaces; the
    // stronger line is reserved for inputs / floating layers that need an edge.
    "--bdg-border": rgba(spec.neutral, 0.08),
    "--bdg-border-strong": rgba(spec.neutral, 0.16),
    "--bdg-text": spec.text,
    "--bdg-text-dim": spec.textDim,
    "--bdg-text-faint": rgba(spec.neutral, 0.55),
    "--bdg-accent": spec.accent,
    "--bdg-accent-2": spec.accent2,
    "--bdg-danger": spec.danger,
    "--bdg-amber": spec.amber,
    "--bdg-bpm": spec.bpm,
    "--bdg-marker": spec.accent,
    "--bdg-marker-selected": spec.amber,
    "--bdg-playhead": spec.danger,
    "--bdg-bg-rgb": rgbTriple(spec.bg),
    "--bdg-panel-rgb": rgbTriple(spec.panel),
    "--bdg-neutral": rgbTriple(spec.neutral),
    "--bdg-accent-rgb": rgbTriple(spec.accent),
    "--bdg-accent2-rgb": rgbTriple(spec.accent2),
    "--bdg-danger-rgb": rgbTriple(spec.danger),
    "--bdg-amber-rgb": rgbTriple(spec.amber),
    "--bdg-bpm-rgb": rgbTriple(spec.bpm),
    "--bdg-mask": rgba(spec.bg, 0.9),
    // `--bdg-shadow` is owned by the Appearance preferences (shadow strength),
    // not the theme, so it is intentionally not set here.
  };
}

/** Apply a resolved spec to the document + canvas palette. Session-persistent
 *  overrides are NOT stored here; this only paints the current theme. */
export function applyTheme(spec: ThemeSpec): void {
  const root = document.documentElement;
  for (const [name, value] of Object.entries(buildCssVars(spec))) {
    root.style.setProperty(name, value);
  }
  // Light themes use Element Plus's light base; dark themes keep the dark base.
  root.classList.toggle("dark", !isLightColor(spec.bg));
  Object.assign(COLORS, buildCanvasColors(spec));
}
