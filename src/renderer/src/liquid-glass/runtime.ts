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
  setLayerTexture?(name: string, source: TexImageSource): void;
  deleteLayerTexture?(name: string): void;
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

/**
 * Theme-aware SVG wallpaper used by the main glass layer, classic toggle and
 * welcome window. Glass glows stay neutral (white/black on the theme
 * background) so lenses still have luminance variation to refract without
 * painting every glass surface with the accent colour.
 */
export function buildGlassWallpaper(w: number, h: number): string {
  const rootStyle = getComputedStyle(document.documentElement);
  const bgRaw = rootStyle.getPropertyValue("--bdg-bg").trim();
  const bg = parseCssColor(bgRaw || "#0d0d0e");
  const bgHex = hexFromRgb([bg[0], bg[1], bg[2]]);
  const dark = document.documentElement.classList.contains("dark");
  const glow = dark ? "#ffffff" : "#000000";
  const glowOp = dark ? 0.06 : 0.05;
  const glowOp2 = dark ? 0.03 : 0.025;
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${Math.max(1, Math.round(w))}" height="${Math.max(1, Math.round(h))}">
<defs>
<linearGradient id="g" x1="0" y1="0" x2="0.7" y2="1">
<stop offset="0" stop-color="${bgHex}"/><stop offset="1" stop-color="${bgHex}"/>
</linearGradient>
<radialGradient id="a" cx="0.14" cy="0.1" r="0.7">
<stop offset="0" stop-color="${glow}" stop-opacity="${glowOp}"/><stop offset="1" stop-color="${glow}" stop-opacity="0"/>
</radialGradient>
<radialGradient id="b" cx="0.9" cy="0.95" r="0.65">
<stop offset="0" stop-color="${glow}" stop-opacity="${glowOp2}"/><stop offset="1" stop-color="${glow}" stop-opacity="0"/>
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
  return buildGlassWallpaper(w, h);
}

/** Extract the URL from a CSS `url("...")` token (`--bdg-bg-image`). */
export function extractCssUrl(raw: string): string | null {
  const match = /^url\(\s*(["']?)(.*?)\1\s*\)$/.exec(raw.trim());
  return match?.[2] || null;
}

function loadBackgroundImage(src: string): Promise<HTMLImageElement | null> {
  return new Promise((resolve) => {
    const img = new Image();
    img.decoding = "async";
    img.onload = () => resolve(img);
    img.onerror = () => resolve(null);
    img.src = src;
  });
}

/**
 * Composite the user's background image (fit / repeat / blur / dim) onto the
 * current theme color, mirroring the DOM `.app-bg` layer for the WebGL scene.
 * Returns the synchronous theme wallpaper when no image is configured or it
 * cannot be decoded.
 */
export async function buildGlassWallpaperComposited(
  w: number,
  h: number,
): Promise<string> {
  const fallback = buildGlassWallpaper(w, h);
  const rootStyle = getComputedStyle(document.documentElement);
  const imageUrl = extractCssUrl(rootStyle.getPropertyValue("--bdg-bg-image"));
  if (!imageUrl) return fallback;
  const img = await loadBackgroundImage(imageUrl);
  if (!img) return fallback;
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(w));
  canvas.height = Math.max(1, Math.round(h));
  const ctx = canvas.getContext("2d");
  if (!ctx) return fallback;

  const bgRaw = rootStyle.getPropertyValue("--bdg-bg").trim() || "#0d0d0e";
  const bg = parseCssColor(bgRaw);
  const fit = rootStyle.getPropertyValue("--bdg-bg-size").trim() || "cover";
  const repeat =
    rootStyle.getPropertyValue("--bdg-bg-repeat").trim() || "no-repeat";
  const blurRaw = parseFloat(rootStyle.getPropertyValue("--bdg-bg-blur"));
  const blur = Number.isFinite(blurRaw) ? blurRaw : 0;
  const dimRaw = parseFloat(rootStyle.getPropertyValue("--bdg-bg-dim"));
  const dim = Number.isFinite(dimRaw) ? dimRaw : 0;
  const iw = img.naturalWidth || img.width || 1;
  const ih = img.naturalHeight || img.height || 1;
  const overscan = 1.06;

  ctx.fillStyle = bgRaw;
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  if (blur > 0) ctx.filter = `blur(${blur}px)`;
  if (fit === "auto" && repeat === "repeat") {
    const tw = iw * overscan;
    const th = ih * overscan;
    const startX = ((canvas.width - tw) / 2) % tw;
    const startY = ((canvas.height - th) / 2) % th;
    for (let x = startX - tw; x < canvas.width; x += tw) {
      for (let y = startY - th; y < canvas.height; y += th) {
        ctx.drawImage(img, x, y, tw, th);
      }
    }
  } else {
    let scale = overscan;
    if (fit === "cover" || fit === "contain") {
      // Mirror DOM `background-size` on the element first, then apply the
      // single 1.06 overscan (same as `.app-bg` transform: scale(1.06)).
      const factor =
        fit === "cover"
          ? Math.max(canvas.width / iw, canvas.height / ih)
          : Math.min(canvas.width / iw, canvas.height / ih);
      scale = factor * overscan;
    }
    const dw = iw * scale;
    const dh = ih * scale;
    ctx.drawImage(
      img,
      (canvas.width - dw) / 2,
      (canvas.height - dh) / 2,
      dw,
      dh,
    );
  }
  ctx.filter = "none";
  if (dim > 0) {
    ctx.fillStyle = `rgba(${Math.round(bg[0] * 255)}, ${Math.round(bg[1] * 255)}, ${Math.round(bg[2] * 255)}, ${dim})`;
    ctx.fillRect(0, 0, canvas.width, canvas.height);
  }
  try {
    return canvas.toDataURL("image/png");
  } catch {
    return fallback;
  }
}
