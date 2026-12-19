/* ============================================================================
 * welcome-glass —— 欢迎窗口的液态玻璃按钮接管
 *
 * 欢迎页是独立入口（没有 Vue、没有主窗口的 LiquidGlassLayer），这里用同一套
 * 原版引擎（glass-engine + components）把「新建工程 / 打开工程…」和最近工程
 * 列表行换成参考仓的 Transparent Liquid Button（无 tint、无 surfaceColor）：
 *   · 视觉 100% 由 LiquidButton 绘制
 *   · DOM 只留图标/文字与布局（原生底色清掉、指针交给玻璃层）
 *   · 点击由玻璃 el 转给原生按钮，键盘/无障碍语义不变
 * ========================================================================== */
import shadersUrl from "./liquid-glass/gl-shaders.js?url";
import engineUrl from "./liquid-glass/glass-engine.js?url";
import physicsUrl from "./liquid-glass/physics.js?url";
import componentsUrl from "./liquid-glass/components.js?url";
import "./liquid-glass/glass-base.css";

interface Item {
  kind: "button" | "row";
  native: HTMLElement;
  comp: any;
  lastH?: number;
}

function loadScript(src: string): Promise<void> {
  return new Promise((resolve, reject) => {
    const s = document.createElement("script");
    s.src = src;
    s.async = false;
    s.onload = () => resolve();
    s.onerror = () => reject(new Error(`script load failed: ${src}`));
    document.head.appendChild(s);
  });
}

function parseColor(input: string): [number, number, number] {
  const s = input.trim();
  const rgb = s.match(/rgba?\(([^)]+)\)/);
  if (rgb) {
    const p = rgb[1]
      .split(/[\s,/]+/)
      .filter(Boolean)
      .map(parseFloat);
    return [(p[0] || 0) / 255, (p[1] || 0) / 255, (p[2] || 0) / 255];
  }
  const h = s.match(/^#([0-9a-f]{3,8})$/i);
  if (h) {
    let v = h[1];
    if (v.length === 3)
      v = v
        .split("")
        .map((c) => c + c)
        .join("");
    const n = parseInt(v.slice(0, 6), 16);
    return [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255];
  }
  return [0.05, 0.05, 0.055];
}

function cssTriple(
  name: string,
  fallback: [number, number, number],
): [number, number, number] {
  const raw = getComputedStyle(document.documentElement)
    .getPropertyValue(name)
    .trim();
  if (!raw) return fallback;
  const p = raw.split(/[\s,]+/).map(parseFloat);
  if (p.length < 3 || p.some((v) => Number.isNaN(v))) return fallback;
  return [p[0] / 255, p[1] / 255, p[2] / 255];
}

function hex(c: [number, number, number]): string {
  const f = (v: number) =>
    Math.max(0, Math.min(255, Math.round(v * 255)))
      .toString(16)
      .padStart(2, "0");
  return `#${f(c[0])}${f(c[1])}${f(c[2])}`;
}

/* 壁纸：主题底色 + 一团与主题强调色同调的柔光，给玻璃的 lens 边缘一点明暗起伏 */
function buildWallpaper(w: number, h: number): string {
  const bgRaw = getComputedStyle(document.documentElement)
    .getPropertyValue("--bdg-bg")
    .trim();
  const bg = parseColor(bgRaw || "#0d0d0e");
  const acc = cssTriple("--bdg-accent-rgb", [0, 136, 255]);
  const bgHex = hex(bg);
  const glow = hex(acc);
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

export function initWelcomeGlass(): { refreshTheme: () => void } {
  const canvas = document.createElement("canvas");
  canvas.className = "lg-canvas";
  document.body.appendChild(canvas);
  const host = document.createElement("div");
  host.className = "lg-host";
  // 宿主须压在页面内容之上：欢迎页内容都是普通流，z 2 足够
  host.style.zIndex = "2";
  document.body.appendChild(host);

  let engine: any = null;
  let C: any = null;
  let ctx: any = null;
  let items: Item[] = [];
  const disposed = false;
  /** Idle pages skip WebGL work: only render while interacting / settling. */
  const ACTIVE_AFTER_INPUT_MS = 1800;
  let activeUntil = 0;
  let pointerDowns = 0;
  let lastScanAt = 0;
  let needsRender = true;
  const markActive = (ms = ACTIVE_AFTER_INPUT_MS): void => {
    const until = performance.now() + ms;
    if (until > activeUntil) activeUntil = until;
  };

  const paintWallpaper = (): void => {
    if (!engine) return;
    engine.loadWallpaper(buildWallpaper(window.innerWidth, window.innerHeight));
    needsRender = true;
    markActive();
  };

  /** Returns true when the interactive controls had to be rebuilt. */
  const rescan = (): boolean => {
    if (!engine) return false;
    const natives = Array.from(
      document.querySelectorAll<HTMLElement>(".liquid-glass"),
    );
    // 节点被替换（最近工程重新 render）或数量变了 → 全量重建
    const stale =
      natives.length !== items.length ||
      natives.some((n, i) => items[i]?.native !== n) ||
      items.some((it) => !it.native.isConnected);
    if (!stale) return false;
    for (const it of items) {
      try {
        it.comp?.el?.remove();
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
      const comp = new C.LiquidButton(ctx, {
        label: "",
        height: Math.round(r.height),
        fontSize: row ? 12 : 14,
        padH: 0,
        textColor: "#ffffff",
        // 参考仓的 Transparent Liquid Button：无 tint、无 surfaceColor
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
    if (disposed) return;
    requestAnimationFrame(frame);
    if (!engine || document.hidden) return;
    const now = performance.now();
    // Cheap periodic rescan catches DOM swaps that did not go through the
    // observer; only pay for layout work when something is actually active.
    if (now - lastScanAt >= 500) {
      lastScanAt = now;
      if (rescan()) {
        needsRender = true;
        markActive(800);
      }
    }
    if (needsRender === false && pointerDowns === 0 && now >= activeUntil)
      return;
    needsRender = false;
    try {
      for (const it of items) it.native.style.transform = "";
      for (const it of items) {
        const r = it.native.getBoundingClientRect();
        if (r.width < 1 || r.height < 1) continue;
        const el = it.comp.el as HTMLElement;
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
      const els: any[] = [];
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
  };

  const boot = async (): Promise<void> => {
    await loadScript(shadersUrl);
    await loadScript(engineUrl);
    await loadScript(physicsUrl);
    await loadScript(componentsUrl);
    const GE = (window as any).GlassEngine;
    C = (window as any).Components;
    if (!GE || !C) {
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
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      engine.resize(window.innerWidth, window.innerHeight, dpr);
      paintWallpaper();
    };
    resize();
    window.addEventListener("resize", resize);
    const activate = (): void => markActive();
    const down = (): void => {
      pointerDowns++;
      markActive(4000);
    };
    const up = (): void => {
      pointerDowns = Math.max(0, pointerDowns - 1);
      markActive();
    };
    window.addEventListener("pointerdown", down, true);
    window.addEventListener("pointerup", up, true);
    window.addEventListener("pointercancel", up, true);
    window.addEventListener("pointermove", activate, true);
    window.addEventListener("keydown", activate, true);
    window.addEventListener("focusin", activate, true);
    window.addEventListener("wheel", activate, true);
    window.addEventListener(
      "blur",
      () => {
        pointerDowns = 0;
        markActive();
      },
      true,
    );
    document.addEventListener("visibilitychange", () => {
      if (!document.hidden) {
        needsRender = true;
        markActive();
      }
    });
    new MutationObserver(() => {
      needsRender = true;
      markActive();
    }).observe(document.body, { childList: true, subtree: true });
    ctx = {
      host,
      engine,
      dpr: 1,
      isLight: () => !document.documentElement.classList.contains("dark"),
      haptic: () => {},
    };
    // 画布占据底层（z -1）；body 自己的底色会盖住负 z 画布 —— 交给画布壁画
    document.body.style.background = "transparent";
    rescan();
    markActive(2500);
    needsRender = true;
    requestAnimationFrame(frame);
  };

  void boot();

  return {
    refreshTheme: () => {
      paintWallpaper();
    },
  };
}
