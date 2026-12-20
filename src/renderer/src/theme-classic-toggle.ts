import shadersUrl from "./liquid-glass/gl-shaders.js?url";
import engineUrl from "./liquid-glass/glass-engine.js?url";
import physicsUrl from "./liquid-glass/physics.js?url";
import componentsUrl from "./liquid-glass/components.js?url";
import {
  accentRgb,
  buildGlassWallpaper,
  buildGlassWallpaperComposited,
  loadGlassRuntime,
  readPanelColor,
  type GlassComponentInstance,
  type GlassContext,
  type GlassEngineInstance,
} from "./liquid-glass/runtime";

const GLASS_SCRIPT_URLS = [shadersUrl, engineUrl, physicsUrl, componentsUrl];
const ACTIVE_AFTER_INPUT_MS = 1200;

function isClassicMode(): boolean {
  return window.__BDG_THEME__ === "classic";
}

function initClassicToggle(): void {
  if (!isClassicMode()) return;

  let canvas: HTMLCanvasElement | null = null;
  let host: HTMLDivElement | null = null;
  let engine: GlassEngineInstance | null = null;
  let comp: GlassComponentInstance | null = null;
  let nativeEl: HTMLElement | null = null;
  let raf = 0;
  let setupPending = false;
  let scanQueued = false;
  let failed = false;
  let activeUntil = 0;
  let pointerDowns = 0;
  let wallpaperW = 0;
  let wallpaperH = 0;
  let wallpaperToken = 0;
  let appearanceTimer = 0;
  let observer: MutationObserver | null = null;
  const cleanups: Array<() => void> = [];
  const compAnimating = (): boolean => {
    if (!comp) return false;
    const c = comp as GlassComponentInstance & {
      isAnimating?: () => boolean;
    };
    return c.isAnimating?.() === true;
  };

  const scheduleFrame = (): void => {
    if (failed || !comp || !nativeEl || raf || document.hidden) return;
    if (performance.now() >= activeUntil && !compAnimating()) return;
    raf = requestAnimationFrame(frame);
  };

  function markActive(ms = ACTIVE_AFTER_INPUT_MS): void {
    activeUntil = Math.max(activeUntil, performance.now() + ms);
    scheduleFrame();
  }

  function refreshWallpaper(force = false): void {
    if (!engine) return;
    const w = window.innerWidth;
    const h = window.innerHeight;
    if (!force && w === wallpaperW && h === wallpaperH) return;
    wallpaperW = w;
    wallpaperH = h;
    // Apply the theme-colored fallback immediately, then composite the user's
    // background image asynchronously when present.
    const wp = buildGlassWallpaper(w, h);
    engine.loadWallpaper(wp);
    const token = ++wallpaperToken;
    void buildGlassWallpaperComposited(w, h).then((composed) => {
      if (
        failed ||
        token !== wallpaperToken ||
        !engine ||
        w !== wallpaperW ||
        h !== wallpaperH ||
        composed === wp
      )
        return;
      engine.loadWallpaper(composed);
      markActive(300);
    });
  }

  function resizeEngine(): void {
    if (!engine) return;
    const w = window.innerWidth;
    const h = window.innerHeight;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    engine.resize(w, h, dpr);
    refreshWallpaper();
    markActive();
  }

  function ensureEngine(): void {
    if (engine) return;
    const GE = window.GlassEngine;
    if (!GE) throw new Error("GlassEngine not loaded");
    canvas = document.createElement("canvas");
    canvas.className = "lg-exp-classic-canvas";
    canvas.style.cssText =
      "position:fixed;inset:0;width:100vw;height:100vh;z-index:160;pointer-events:none;display:none;";
    host = document.createElement("div");
    host.className = "lg-exp-classic-host";
    host.style.cssText =
      "position:fixed;inset:0;z-index:161;pointer-events:none;overflow:visible;display:none;";
    document.body.appendChild(canvas);
    document.body.appendChild(host);
    engine = new GE.GlassEngine(canvas, {
      alpha: true,
      premultipliedAlpha: true,
    });
    resizeEngine();
  }

  function stopFrame(): void {
    if (raf) {
      cancelAnimationFrame(raf);
      raf = 0;
    }
  }

  function destroyComp(): void {
    stopFrame();
    if (comp) {
      try {
        comp.destroy?.();
      } catch {
        /* noop */
      }
      comp = null;
    }
    nativeEl = null;
  }

  function hideOverlay(): void {
    if (canvas) canvas.style.display = "none";
    if (host) host.style.display = "none";
  }

  function frame(): void {
    raf = 0;
    if (failed || !comp || !nativeEl?.isConnected) {
      destroyComp();
      hideOverlay();
      return;
    }
    const r = nativeEl.getBoundingClientRect();
    if (r.width < 4 || r.height < 4 || !nativeEl.closest(".settings-panel")) {
      hideOverlay();
      return;
    }
    if (canvas) canvas.style.display = "block";
    if (host) host.style.display = "block";
    comp.el.style.left = `${r.left + (r.width - 64) / 2}px`;
    comp.el.style.top = `${r.top + (r.height - 28) / 2}px`;
    try {
      const els = comp.buildRender ? comp.buildRender() : [];
      engine?.render(els, {
        wallpaperSize: [window.innerWidth, window.innerHeight],
        overlay: true,
      });
    } catch (e) {
      window.__classicToggleErr = String((e as { stack?: string })?.stack || e);
    }
    if (performance.now() < activeUntil || compAnimating()) scheduleFrame();
  }

  function setup(sw: HTMLElement): void {
    if (nativeEl === sw && comp) return;
    destroyComp();
    nativeEl = sw;
    ensureEngine();
    const C = window.Components;
    const ctor = C?.LiquidToggle;
    if (!C || !ctor || !engine || !host)
      throw new Error("glass runtime not ready");
    const ctx: GlassContext = {
      host,
      engine,
      engineTop: null,
      dpr: 1,
      // 墙纸是固定的深色玻璃背景；经典浅色预设下也必须走暗色分支，
      // 否则会画出浅色 Toggle 叠在深色墙纸上。
      isLight: () => false,
      haptic: () => {},
      accent: accentRgb,
    };
    comp = new ctor(ctx, {
      selected: sw.getAttribute("aria-checked") === "true",
      width: 64,
      z: 11,
      inCard: true,
      cardColor: readPanelColor(document.querySelector(".settings-panel")),
      onChange: (v: boolean) => {
        const cur =
          nativeEl && nativeEl.getAttribute("aria-checked") === "true";
        if (nativeEl && cur !== v) nativeEl.click();
        markActive();
      },
    });
    if (canvas) canvas.style.display = "block";
    if (host) host.style.display = "block";
    markActive();
  }

  function fail(e: unknown): void {
    setupPending = false;
    failed = true;
    destroyComp();
    hideOverlay();
    observer?.disconnect();
    observer = null;
    document.documentElement.classList.add("bdg-glass-failed");
    window.__classicToggleErr = String((e as { stack?: string })?.stack || e);
  }

  function scan(): void {
    if (failed || !isClassicMode()) return;
    const sw = document.querySelector<HTMLElement>(
      ".settings-panel .lg-exp-switch",
    );
    if (!sw) {
      if (comp) destroyComp();
      hideOverlay();
      return;
    }
    if (sw === nativeEl && comp) return;
    if (setupPending) return;
    setupPending = true;
    loadGlassRuntime(GLASS_SCRIPT_URLS)
      .then(() => {
        setupPending = false;
        if (failed || !sw.isConnected || !isClassicMode()) return;
        try {
          setup(sw);
        } catch (e) {
          fail(e);
        }
      })
      .catch((e) => {
        fail(e);
      });
  }

  function queueScan(): void {
    if (failed || scanQueued) return;
    scanQueued = true;
    queueMicrotask(() => {
      scanQueued = false;
      scan();
    });
  }

  const listen = <K extends keyof WindowEventMap>(
    type: K,
    handler: (event: WindowEventMap[K]) => void,
    capture = false,
  ): void => {
    window.addEventListener(type, handler, capture);
    cleanups.push(() => window.removeEventListener(type, handler, capture));
  };

  listen("resize", () => {
    resizeEngine();
    queueScan();
  });
  /* Theme / accent / background settings changed: rebuild the wallpaper so the
   * classic toggle overlay does not keep a stale image until the next resize. */
  const onAppearance = (): void => {
    if (failed || !engine || appearanceTimer) return;
    appearanceTimer = window.setTimeout(() => {
      appearanceTimer = 0;
      if (failed) return;
      refreshWallpaper(true);
      markActive(300);
    }, 60);
  };
  window.addEventListener("bdg-appearance-changed", onAppearance);
  cleanups.push(() =>
    window.removeEventListener("bdg-appearance-changed", onAppearance),
  );
  listen(
    "pointermove",
    () => {
      if (pointerDowns > 0) markActive();
    },
    true,
  );
  listen(
    "pointerdown",
    () => {
      pointerDowns++;
      markActive();
    },
    true,
  );
  const releasePointer = (): void => {
    pointerDowns = Math.max(0, pointerDowns - 1);
    markActive();
  };
  listen("pointerup", releasePointer, true);
  listen("pointercancel", releasePointer, true);
  listen(
    "blur",
    () => {
      pointerDowns = 0;
      markActive();
    },
    true,
  );
  const onVisibility = (): void => {
    if (!document.hidden) markActive();
  };
  document.addEventListener("visibilitychange", onVisibility);
  cleanups.push(() =>
    document.removeEventListener("visibilitychange", onVisibility),
  );

  observer = new MutationObserver(() => {
    queueScan();
    if (comp) markActive(600);
  });
  observer.observe(document.body, {
    childList: true,
    subtree: true,
    attributes: true,
    attributeFilter: ["class", "aria-checked"],
  });
  cleanups.push(() => {
    observer?.disconnect();
    observer = null;
  });

  const cleanup = (): void => {
    failed = true;
    wallpaperToken++;
    if (appearanceTimer) {
      window.clearTimeout(appearanceTimer);
      appearanceTimer = 0;
    }
    stopFrame();
    destroyComp();
    for (const fn of cleanups.splice(0)) fn();
    try {
      engine?.dispose?.();
    } catch {
      /* noop */
    }
    canvas?.remove();
    host?.remove();
    canvas = null;
    host = null;
    engine = null;
  };
  window.addEventListener("pagehide", cleanup, { once: true });

  scan();
}

initClassicToggle();
