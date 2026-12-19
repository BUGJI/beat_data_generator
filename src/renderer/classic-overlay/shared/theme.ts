/**
 * Theme tokens and pure derivations shared by the Electron main process, the
 * renderer and the standalone welcome window.
 *
 * A theme is a small set of semantic tokens (`ThemeSpec`). Presets are complete
 * token sets; the user's custom edits are stored as a partial override on top of
 * the chosen preset. The resolved spec yields CSS custom properties and the
 * canvas palette.
 *
 * This module deliberately has no framework or DOM dependencies, so the main
 * process can resolve a window background color before the renderer loads.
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

/**
 * Presets are shown in "family" order: each base theme is followed by its
 * "vivid" variant, and light comes last as the sole bright exception. The order
 * here is purely presentational — shareable theme codes use the frozen id list
 * below, so tiles can be rearranged or retired without invalidating old codes.
 */
export const THEME_PRESETS: ThemePreset[] = [
  { id: "default", name: "default", spec: DEFAULT_SPEC },
  {
    id: "deepspace-vivid",
    name: "deepspaceVivid",
    spec: {
      bg: "#0e1116",
      panel: "#161a21",
      raised: "#1b2028",
      sunken: "#10131a",
      menu: "#1c222b",
      text: "#e6ebf2",
      textDim: "#8b97a8",
      neutral: "#94a3b8",
      accent: "#38bdf8",
      accent2: "#34d399",
      danger: "#f43f5e",
      amber: "#fbbf24",
      bpm: "#f59e0b",
      laneBpmBg: "#151a20",
      laneMarkerBg: "#181c22",
      laneMarkerAlt: "#1a1f26",
      markerDim: "#5c6470",
      bpmPointSelected: "#ffffff",
    },
  },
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
    id: "midnight-vivid",
    name: "midnightVivid",
    spec: {
      bg: "#0d0b14",
      panel: "#171325",
      raised: "#1d1830",
      sunken: "#100c1c",
      menu: "#201a36",
      text: "#ece8f5",
      textDim: "#9a93ad",
      neutral: "#a99fc0",
      accent: "#a78bfa",
      accent2: "#f472b6",
      danger: "#fb7185",
      amber: "#fbbf24",
      bpm: "#f59e0b",
      laneBpmBg: "#171327",
      laneMarkerBg: "#191428",
      laneMarkerAlt: "#1c1730",
      markerDim: "#6b6480",
      bpmPointSelected: "#ffffff",
    },
  },
  {
    id: "forest",
    name: "forest",
    spec: {
      bg: "#0d0d0e",
      panel: "#161617",
      raised: "#1f1f21",
      sunken: "#101011",
      menu: "#222224",
      text: "#f5f5f5",
      textDim: "#a1a1aa",
      neutral: "#a1a1aa",
      accent: "#34d399",
      accent2: "#8ba7a0",
      danger: "#f87171",
      amber: "#fbbf24",
      bpm: "#f59e0b",
      laneBpmBg: "#151516",
      laneMarkerBg: "#181819",
      laneMarkerAlt: "#1b1b1c",
      markerDim: "#5f5f63",
      bpmPointSelected: "#ffffff",
    },
  },
  {
    id: "forest-vivid",
    name: "forestVivid",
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
      bg: "#0d0d0e",
      panel: "#161617",
      raised: "#1f1f21",
      sunken: "#101011",
      menu: "#222224",
      text: "#f5f5f5",
      textDim: "#a1a1aa",
      neutral: "#a1a1aa",
      accent: "#fb923c",
      accent2: "#a3917c",
      danger: "#f87171",
      amber: "#fbbf24",
      bpm: "#f59e0b",
      laneBpmBg: "#151516",
      laneMarkerBg: "#181819",
      laneMarkerAlt: "#1b1b1c",
      markerDim: "#5f5f63",
      bpmPointSelected: "#ffffff",
    },
  },
  {
    id: "amber-vivid",
    name: "amberVivid",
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
      bg: "#101010",
      panel: "#191919",
      raised: "#202020",
      sunken: "#131313",
      menu: "#232323",
      text: "#e8e8e8",
      textDim: "#a1a1aa",
      neutral: "#a1a1aa",
      accent: "#9ca3af",
      accent2: "#7f8a98",
      danger: "#f87171",
      amber: "#fbbf24",
      bpm: "#f59e0b",
      laneBpmBg: "#171717",
      laneMarkerBg: "#1b1b1b",
      laneMarkerAlt: "#1f1f1f",
      markerDim: "#6b6b6b",
      bpmPointSelected: "#ffffff",
    },
  },
  {
    id: "graphite-vivid",
    name: "graphiteVivid",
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
      bg: "#f4f4f4",
      panel: "#ffffff",
      raised: "#eeeeee",
      sunken: "#e6e6e6",
      menu: "#ffffff",
      text: "#1f1f1f",
      textDim: "#5c5c5c",
      neutral: "#6b6b6b",
      accent: "#2563eb",
      accent2: "#5c6b7a",
      danger: "#dc2626",
      amber: "#b45309",
      bpm: "#b45309",
      laneBpmBg: "#f0f0f0",
      laneMarkerBg: "#f6f6f6",
      laneMarkerAlt: "#eeeeee",
      markerDim: "#8a8a8a",
      bpmPointSelected: "#1f1f1f",
    },
  },
];

/** Retired preset ids → the preset that replaced them. Keeps persisted settings
 *  and previously shared theme codes working after a preset is removed. */
export const RETIRED_PRESET_ALIASES: Record<string, string> = {
  "light-vivid": "light",
};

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

export function normalizeHex(hex: string): string | null {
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

export function rgba(hex: string, alpha: number): string {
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
  const target = RETIRED_PRESET_ALIASES[id] ?? id;
  return THEME_PRESETS.find((p) => p.id === target);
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
