/* ============================================================================
 * welcome-glass —— 欢迎窗口的液态玻璃按钮接管
 *
 * 欢迎页是独立窗口（没有 Vue，也没有主窗口的 LiquidGlassLayer），因此复用同一套
 * 原版引擎（glass-engine + components）。新建工程 / 打开工程、最近工程行
 * 由原版 Transparent Liquid Button（无 tint、无 surfaceColor）接管：
 *   · 视觉 100% 由 LiquidButton 绘制
 *   · DOM 只保留图标/文字与布局，原生底色让位（透明），指针交互走下面这层
 *   · 点击回退到 el 转到原版按钮，键盘/无障碍命中不变
 * ========================================================================== */
import shadersUrl from "./liquid-glass/gl-shaders.js?url";
import engineUrl from "./liquid-glass/glass-engine.js?url";
import physicsUrl from "./liquid-glass/physics.js?url";
import componentsUrl from "./liquid-glass/components.js?url";
import "./liquid-glass/glass-base.css";
import {
  buildThemeWallpaper,
  loadGlassRuntime,
  type GlassComponentInstance,
  type GlassComponents,
  type GlassContext,
  type GlassEngineInstance,
} from "./liquid-glass/runtime";

interface Item {
  kind: "button" | "row";
  native: HTMLElement;
  comp: GlassComponentInstance;
  lastH?: number;
}

export interface WelcomeGlassController {
  refreshTheme: () => void;
  dispose: () => void;
}

const GLASS_SCRIPT_URLS = [shadersUrl, engineUrl, physicsUrl, componentsUrl];

export function initWelcomeGlass(): WelcomeGlassController {
  const canvas = document.createElement("canvas");
  canvas.className = "lg-canvas";
  document.body.appendChild(canvas);
  const host = document.createElement("div");
  host.className = "lg-host";
  // 叠在欢迎页内容之上，欢迎页内容自身靠 z 2 足够
  host.style.zIndex = "2";
  document.body.appendChild(host);

  let engine: GlassEngineInstance | null = null;
  let C: GlassComponents | null = null;
  let ctx: GlassContext | null = null;
  let items: Item[] = [];
  let disposed = false;
  let raf = 0;
  let observer: MutationObserver | null = null;
  const cleanups: Array<() => void> = [];

  /** Idle pages skip WebGL work: only render while interacting / settling. */
  const ACTIVE_AFTER_INPUT_MS = 1200;
  let activeUntil = 0;
  let pointerDowns = 0;
  let lastScanAt = 0;
  let needsRender = true;

  const anyAnimating = (): boolean => {
    for (const it of items) {
      const c = it.comp as GlassComponentInstance & {
        isAnimating?: () => boolean;
      };
      if (c?.isAnimating?.()) return true;
    }
    return false;
  };

  const markActive = (ms = ACTIVE_AFTER_INPUT_MS): void => {
    const until = performance.now() + ms;
    if (until > activeUntil) activeUntil = until;
    scheduleFrame();
  };

  const scheduleFrame = (): void => {
    if (disposed || raf || !engine || document.hidden) return;
    const now = performance.now();
    if (!needsRender && now >= activeUntil && !anyAnimating()) return;
    raf = requestAnimationFrame(frame);
  };

  const listen = <K extends keyof WindowEventMap>(
    target: Window,
    type: K,
    handler: (event: WindowEventMap[K]) => void,
    capture = false,
  ): void => {
    target.addEventListener(type, handler, capture);
    cleanups.push(() => target.removeEventListener(type, handler, capture));
  };

  const paintWallpaper = (): void => {
    if (!engine) return;
    engine.loadWallpaper(
      buildThemeWallpaper(window.innerWidth, window.innerHeight),
    );
    needsRender = true;
    markActive();
  };

  /** Returns true when the interactive controls had to be rebuilt. */
  const rescan = (): boolean => {
    const LiquidButton = C?.LiquidButton;
    if (!engine || !LiquidButton || !ctx) return false;
    const natives = Array.from(
      document.querySelectorAll<HTMLElement>(".liquid-glass"),
    );
    // 节点被替换（例如最近列表重新 render）时旧 comp 的引用已失效 → 全量重建
    const stale =
      natives.length !== items.length ||
      natives.some((n, i) => items[i]?.native !== n) ||
      items.some((it) => !it.native.isConnected);
    if (!stale) return false;
    for (const it of items) {
      try {
        it.comp.destroy?.();
        it.comp.el.remove();
        it.native.classList.remove("liquid-native-hidden");
        it.native.style.removeProperty("background");
        it.native.style.removeProperty("background-color");
        it.native.style.removeProperty("transform");
      } catch {
        /* noop */
      }
    }
    items = [];
    for (const native of natives) {
      const row = native.classList.contains("item");
      const r = native.getBoundingClientRect();
      if (r.width < 4 || r.height < 4) continue;
      const comp = new LiquidButton(ctx, {
        label: "",
        height: Math.round(r.height),
        fontSize: row ? 12 : 14,
        padH: 0,
        textColor: "#ffffff",
        // 参考页的 Transparent Liquid Button：无 tint、无 surfaceColor
        tint: null,
        surfaceColor: null,
        isInteractive: true,
        z: row ? 9 : 10,
        onClick: () => native.click(),
      });
      comp.el.style.left = `${Math.round(r.left)}px`;
      comp.el.style.top = `${Math.round(r.top)}px`;
      comp.el.style.width = `${Math.round(r.width)}px`;
      comp.el.style.height = `${Math.round(r.height)}px`;
      comp.el.style.padding = "0";
      comp.el.style.minWidth = "0";
      native.classList.add("liquid-native-hidden");
      native.style.setProperty("background", "transparent", "important");
      native.style.setProperty("background-color", "transparent", "important");
      native.style.setProperty("border-color", "transparent", "important");
      native.style.setProperty("box-shadow", "none", "important");
      items.push({
        kind: row ? "row" : "button",
        native,
        comp,
        lastH: Math.round(r.height),
      });
    }
    return true;
  };

  const frame = (): void => {
    raf = 0;
    if (disposed || !engine || document.hidden) return;
    const now = performance.now();
    // Cheap periodic rescan catches DOM swaps while active; the mutation
    // observer wakes the loop for inactive pages.
    if (now - lastScanAt >= 500) {
      lastScanAt = now;
      if (rescan()) {
        needsRender = true;
        markActive(800);
      }
    }
    if (needsRender || now < activeUntil || anyAnimating()) {
      needsRender = false;
      try {
        for (const it of items) it.native.style.transform = "";
        for (const it of items) {
          const r = it.native.getBoundingClientRect();
          if (r.width < 1 || r.height < 1) continue;
          const el = it.comp.el;
          el.style.left = `${Math.round(r.left)}px`;
          el.style.top = `${Math.round(r.top)}px`;
          el.style.width = `${Math.round(r.width)}px`;
          el.style.height = `${Math.round(r.height)}px`;
          const h = Math.round(r.height);
          if (it.lastH !== h) {
            it.lastH = h;
            it.comp.opts.height = h;
          }
        }
        const els: unknown[] = [];
        for (const it of items) {
          if (it.comp.buildRender) els.push(...it.comp.buildRender());
        }
        for (const it of items) {
          const t = it.comp.el.style.transform;
          if (it.native.style.transform !== t) it.native.style.transform = t;
        }
        engine.render(els, {
          wallpaperSize: [window.innerWidth, window.innerHeight],
        });
      } catch (e) {
        console.error("[welcome-glass] frame", e);
      }
    }
    scheduleFrame();
  };

  const boot = async (): Promise<void> => {
    await loadGlassRuntime(GLASS_SCRIPT_URLS);
    if (disposed) return;
    const GE = window.GlassEngine;
    C = window.Components ?? null;
    const P = window.Physics;
    if (!GE || !C || !P) {
      console.error("[welcome-glass] 引擎未挂载");
      return;
    }
    try {
      engine = new GE.GlassEngine(canvas);
    } catch (e) {
      console.error("[welcome-glass] WebGL2 不可用", e);
      return;
    }
    const resize = (): void => {
      if (!engine) return;
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      engine.resize(window.innerWidth, window.innerHeight, dpr);
      paintWallpaper();
    };
    resize();
    listen(window, "resize", resize);
    const down = (): void => {
      pointerDowns++;
      markActive();
    };
    const up = (): void => {
      pointerDowns = Math.max(0, pointerDowns - 1);
      markActive();
    };
    // 悬停不驱动 WebGL；只有按住拖动期间的 pointermove 需要保持帧循环。
    const move = (): void => {
      if (pointerDowns > 0) markActive();
    };
    listen(window, "pointerdown", down, true);
    listen(window, "pointerup", up, true);
    listen(window, "pointercancel", up, true);
    listen(window, "pointermove", move, true);
    listen(
      window,
      "blur",
      () => {
        pointerDowns = 0;
        markActive();
      },
      true,
    );
    const onVisibility = (): void => {
      if (!document.hidden) {
        needsRender = true;
        markActive();
      }
    };
    document.addEventListener("visibilitychange", onVisibility);
    cleanups.push(() =>
      document.removeEventListener("visibilitychange", onVisibility),
    );
    observer = new MutationObserver(() => {
      needsRender = true;
      markActive();
    });
    observer.observe(document.body, { childList: true, subtree: true });
    ctx = {
      host,
      engine,
      engineTop: null,
      dpr: 1,
      isLight: () => !document.documentElement.classList.contains("dark"),
      haptic: () => {},
    };
    // 画布占据底层（z -1），body 自己的底色留白，由引擎在下面画壁纸
    document.body.style.background = "transparent";
    rescan();
    markActive(2500);
    needsRender = true;
    scheduleFrame();
  };

  void boot().catch((e) => {
    console.error("[welcome-glass] boot", e);
  });

  const dispose = (): void => {
    if (disposed) return;
    disposed = true;
    cancelAnimationFrame(raf);
    raf = 0;
    observer?.disconnect();
    observer = null;
    for (const fn of cleanups.splice(0)) fn();
    for (const it of items) {
      try {
        it.comp.destroy?.();
        it.comp.el.remove();
        it.native.classList.remove("liquid-native-hidden");
        it.native.style.removeProperty("background");
        it.native.style.removeProperty("background-color");
        it.native.style.removeProperty("border-color");
        it.native.style.removeProperty("box-shadow");
        it.native.style.removeProperty("transform");
      } catch {
        /* noop */
      }
    }
    items = [];
    try {
      engine?.dispose?.();
    } catch {
      /* noop */
    }
    engine = null;
    document.body.style.background = "";
    canvas.remove();
    host.remove();
  };

  window.addEventListener("pagehide", dispose, { once: true });

  return {
    refreshTheme: () => {
      paintWallpaper();
    },
    dispose,
  };
}
