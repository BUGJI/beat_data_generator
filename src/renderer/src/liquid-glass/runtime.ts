/**
 * Shared runtime helpers for the liquid-glass overlays (main renderer,
 * welcome window and classic theme switch). Keeping DOM/script loading,
 * colour parsing and wallpaper generation here avoids three diverging copies.
 */

export type RGB = [number, number, number];
export type RGBA = [number, number, number, number];

export interface GlassRenderOptions {
  wallpaperSize?: [number, number];
  overlay?: boolean;
}

export interface GlassEngineInstance {
  gl: WebGL2RenderingContext;
  w: number;
  h: number;
  dpr: number;
  layerTextures?: { has(tex: unknown): boolean };
  resize(width: number, height: number, dpr: number): void;
  loadWallpaper(url: string): void;
  render(elements: readonly unknown[], options?: GlassRenderOptions): void;
  dispose?: () => void;
}

export interface GlassContext {
  host: HTMLElement;
  engine: GlassEngineInstance;
  engineTop: GlassEngineInstance | null;
  dpr: number;
  isLight: () => boolean;
  haptic: () => void;
  /** Current theme accent as normalized [r, g, b] (0..1). */
  accent?: () => RGB;
}

export interface GlassComponentInstance {
  el: HTMLElement;
  opts: Record<string, unknown> & { height?: number };
  buildRender?: () => unknown[];
  destroy?: () => void;
}

export interface GlassComponents {
  [name: string]:
    | (new (
        ctx: GlassContext,
        opts?: Record<string, unknown>,
      ) => GlassComponentInstance)
    | undefined;
}

export interface GlassEngineNamespace {
  GlassEngine: new (
    canvas: HTMLCanvasElement,
    opts?: { alpha?: boolean; premultipliedAlpha?: boolean },
  ) => GlassEngineInstance;
}

declare global {
  interface Window {
    GlassEngine?: GlassEngineNamespace;
    Components?: GlassComponents;
    Physics?: unknown;
    __SHADERS__?: unknown;
  }
}

export function loadScript(src: string): Promise<void> {
  return new Promise((resolve, reject) => {
    const s = document.createElement("script");
    s.src = src;
    s.async = false;
    s.onload = () => resolve();
    s.onerror = () => reject(new Error(`script load failed: ${src}`));
    document.head.appendChild(s);
  });
}

export function glassGlobalsReady(): boolean {
  return Boolean(
    window.GlassEngine?.GlassEngine &&
      window.Components &&
      window.Physics &&
      window.__SHADERS__,
  );
}

let glassLoadPromise: Promise<void> | null = null;

/** Load the UMD glass scripts in order, sharing one in-flight load per page. */
export function loadGlassRuntime(urls: readonly string[]): Promise<void> {
  if (glassGlobalsReady()) return Promise.resolve();
  if (!glassLoadPromise) {
    glassLoadPromise = (async () => {
      for (const src of urls) await loadScript(src);
    })();
  }
  return glassLoadPromise;
}

export function parseCssColor(input: string): RGBA {
  const s = input.trim();
  if (!s) return [0, 0, 0, 0];
  const m = s.match(/rgba?\(([^)]+)\)/);
  if (m) {
    const p = m[1]
      .split(/[\s,/]+/)
      .filter(Boolean)
      .map(parseFloat);
    return [
      (p[0] || 0) / 255,
      (p[1] || 0) / 255,
      (p[2] || 0) / 255,
      p[3] === undefined ? 1 : p[3],
    ];
  }
  const h = s.match(/^#([0-9a-f]{3,8})$/i);
  if (h) {
    let v = h[1];
    if (v.length === 3)
      v = v
        .split("")
        .map((c) => c + c)
        .join("");
    const n = parseInt(v, 16);
    if (v.length === 6)
      return [
        ((n >> 16) & 255) / 255,
        ((n >> 8) & 255) / 255,
        (n & 255) / 255,
        1,
      ];
    if (v.length === 8) {
      return [
        ((n >> 24) & 255) / 255,
        ((n >> 16) & 255) / 255,
        ((n >> 8) & 255) / 255,
        (n & 255) / 255,
      ];
    }
  }
  return [0, 0, 0, 0];
}

function normalizeFallback(fallback: RGB): RGB {
  // Callers pass 0..255 channel triples; tolerate already-normalized values too.
  const big = fallback[0] > 1 || fallback[1] > 1 || fallback[2] > 1;
  return big
    ? [fallback[0] / 255, fallback[1] / 255, fallback[2] / 255]
    : fallback;
}

export function cssRgb(name: string, fallback: RGB): RGB {
  const raw = getComputedStyle(document.documentElement)
    .getPropertyValue(name)
    .trim();
  if (!raw) return normalizeFallback(fallback);
  const p = raw.split(/[\s,]+/).map((v) => parseFloat(v));
  if (p.length < 3 || p.some((v) => Number.isNaN(v)))
    return normalizeFallback(fallback);
  // Accept both space-separated channels ("19 19 22") and hex tokens.
  if (p.length === 3 && p.every((v) => v >= 0 && v <= 255)) {
    return [p[0] / 255, p[1] / 255, p[2] / 255];
  }
  return normalizeFallback(fallback);
}

let accentRawCache: string | null = null;
let accentRgbCache: RGB = [0, 136 / 255, 1];

/** Cached `--bdg-accent-rgb` as normalized channels; re-parsed only when the CSS token changes. */
export function accentRgb(): RGB {
  const raw = getComputedStyle(document.documentElement)
    .getPropertyValue("--bdg-accent-rgb")
    .trim();
  if (raw === accentRawCache) return accentRgbCache;
  accentRawCache = raw;
  const p = raw.split(/[\s,]+/).map((v) => parseFloat(v));
  if (p.length >= 3 && p.every((v) => Number.isFinite(v))) {
    accentRgbCache = [p[0] / 255, p[1] / 255, p[2] / 255];
  } else {
    accentRgbCache = [0, 136 / 255, 1];
  }
  return accentRgbCache;
}

export function readPanelColor(
  panel: Element | null,
  fallback: RGBA = [0.1, 0.1, 0.12, 1],
): RGBA {
  if (!panel) return fallback;
  const raw = String(getComputedStyle(panel).backgroundColor || "");
  const match = raw.match(/rgba?\(([^)]+)\)/);
  if (!match) return fallback;
  const p = match[1]
    .split(/[\s,/]+/)
    .filter(Boolean)
    .map(parseFloat);
  if (p.length < 3) return fallback;
  return [
    p[0] / 255,
    p[1] / 255,
    p[2] / 255,
    p.length > 3 && Number.isFinite(p[3]) ? p[3] : 1,
  ];
}

function hexFromRgb(c: RGB): string {
  const f = (v: number) =>
    Math.max(0, Math.min(255, Math.round(v * 255)))
      .toString(16)
      .padStart(2, "0");
  return `#${f(c[0])}${f(c[1])}${f(c[2])}`;
}

/** Fixed dark wallpaper used by the main glass layer and classic toggle overlay. */
export function buildGlassWallpaper(w: number, h: number): string {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${Math.max(1, Math.round(w))}" height="${Math.max(1, Math.round(h))}">
<defs>
<linearGradient id="g" x1="0" y1="0" x2="0.65" y2="1">
<stop offset="0" stop-color="#1b2230"/><stop offset="0.42" stop-color="#12161d"/><stop offset="1" stop-color="#0a0c10"/>
</linearGradient>
<radialGradient id="a" cx="0.18" cy="0.12" r="0.55">
<stop offset="0" stop-color="#2f4a6b" stop-opacity="0.55"/><stop offset="1" stop-color="#2f4a6b" stop-opacity="0"/>
</radialGradient>
<radialGradient id="b" cx="0.86" cy="0.92" r="0.5">
<stop offset="0" stop-color="#3a2f52" stop-opacity="0.45"/><stop offset="1" stop-color="#3a2f52" stop-opacity="0"/>
</radialGradient>
</defs>
<rect width="100%" height="100%" fill="url(#g)"/>
<rect width="100%" height="100%" fill="url(#a)"/>
<rect width="100%" height="100%" fill="url(#b)"/>
</svg>`;
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
}

/** Theme-aware wallpaper for the standalone welcome window. */
export function buildThemeWallpaper(w: number, h: number): string {
  const rootStyle = getComputedStyle(document.documentElement);
  const bgRaw = rootStyle.getPropertyValue("--bdg-bg").trim();
  const bg = parseCssColor(bgRaw || "#0d0d0e");
  const acc = cssRgb("--bdg-accent-rgb", [0, 136, 255]);
  const bgHex = hexFromRgb([bg[0], bg[1], bg[2]]);
  const glow = hexFromRgb(acc);
  const dark = document.documentElement.classList.contains("dark");
  const glowOp = dark ? 0.26 : 0.22;
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${Math.max(1, Math.round(w))}" height="${Math.max(1, Math.round(h))}">
<defs>
<linearGradient id="g" x1="0" y1="0" x2="0.7" y2="1">
<stop offset="0" stop-color="${bgHex}"/><stop offset="1" stop-color="${bgHex}"/>
</linearGradient>
<radialGradient id="a" cx="0.14" cy="0.1" r="0.7">
<stop offset="0" stop-color="${glow}" stop-opacity="${glowOp}"/><stop offset="1" stop-color="${glow}" stop-opacity="0"/>
</radialGradient>
<radialGradient id="b" cx="0.9" cy="0.95" r="0.65">
<stop offset="0" stop-color="${glow}" stop-opacity="${dark ? 0.14 : 0.18}"/><stop offset="1" stop-color="${glow}" stop-opacity="0"/>
</radialGradient>
</defs>
<rect width="100%" height="100%" fill="url(#g)"/>
<rect width="100%" height="100%" fill="url(#a)"/>
<rect width="100%" height="100%" fill="url(#b)"/>
</svg>`;
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
}
