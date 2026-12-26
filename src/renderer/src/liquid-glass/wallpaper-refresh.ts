import { buildGlassWallpaper, buildGlassWallpaperComposited } from "./runtime";

export interface WallpaperTarget {
  loadWallpaper(src: string): void;
}

export interface WallpaperRefresherOptions {
  fallback?: (w: number, h: number) => string;
  composited?: (w: number, h: number) => Promise<string>;
  /** Called after a composited result replaces the synchronous fallback. */
  onApplied?: () => void;
}

export interface WallpaperRefresher {
  /**
   * Load the synchronous theme fallback into every target immediately, then
   * asynchronously composite the background image and apply it only when this
   * request is still the newest one and `isValid` (if given) still passes.
   */
  refresh(
    targets: readonly WallpaperTarget[],
    w: number,
    h: number,
    isValid?: () => boolean,
  ): Promise<void>;
  /** Invalidate any in-flight composite (engine disposed / replaced). */
  invalidate(): void;
}

export function createWallpaperRefresher(
  options: WallpaperRefresherOptions = {},
): WallpaperRefresher {
  const fallback = options.fallback ?? buildGlassWallpaper;
  const composited = options.composited ?? buildGlassWallpaperComposited;
  const onApplied = options.onApplied;
  let token = 0;

  return {
    invalidate() {
      token++;
    },
    refresh(targets, w, h, isValid) {
      const current = ++token;
      if (!targets.length) return Promise.resolve();
      const wp = fallback(w, h);
      for (const target of targets) target.loadWallpaper(wp);
      return Promise.resolve()
        .then(() => composited(w, h))
        .then((composed) => {
          if (current !== token || composed === wp) return;
          if (isValid && !isValid()) return;
          for (const target of targets) target.loadWallpaper(composed);
          onApplied?.();
        })
        .catch(() => {});
    },
  };
}
