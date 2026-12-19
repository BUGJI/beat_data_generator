import shadersUrl from "./liquid-glass/gl-shaders.js?url";
import engineUrl from "./liquid-glass/glass-engine.js?url";
import physicsUrl from "./liquid-glass/physics.js?url";
import componentsUrl from "./liquid-glass/components.js?url";
(() => {
  if (window.__BDG_THEME__ !== "classic") return;
  const FILES = [shadersUrl, engineUrl, physicsUrl, componentsUrl];
  let loadedPromise = null;
  let canvas = null;
  let host = null;
  let engine = null;
  let comp = null;
  let nativeEl = null;
  let rafId = 0;
  let setupPending = false;

  function loadScript(src) {
    return new Promise((resolve, reject) => {
      const s = document.createElement("script");
      s.src = src;
      s.async = false;
      s.onload = () => {
        resolve();
      };
      s.onerror = () => {
        reject(new Error(`load failed: ${src}`));
      };
      document.head.appendChild(s);
    });
  }
  function ensureLoaded() {
    if (
      window.GlassEngine?.GlassEngine &&
      window.Components &&
      window.Physics &&
      window.__SHADERS__
    ) {
      return Promise.resolve();
    }
    if (!loadedPromise) {
      loadedPromise = (() => {
        let p = Promise.resolve();
        FILES.forEach((f) => {
          p = p.then(() => loadScript(f));
        });
        return p;
      })();
    }
    return loadedPromise;
  }

  function buildWallpaper(w, h) {
    const svg =
      '<svg xmlns="http://www.w3.org/2000/svg" width="' +
      Math.max(1, Math.round(w)) +
      '" height="' +
      Math.max(1, Math.round(h)) +
      '">' +
      "<defs>" +
      '<linearGradient id="g" x1="0" y1="0" x2="0.65" y2="1">' +
      '<stop offset="0" stop-color="#1b2230"/><stop offset="0.42" stop-color="#12161d"/><stop offset="1" stop-color="#0a0c10"/>' +
      "</linearGradient>" +
      '<radialGradient id="a" cx="0.18" cy="0.12" r="0.55"><stop offset="0" stop-color="#2f4a6b" stop-opacity="0.55"/><stop offset="1" stop-color="#2f4a6b" stop-opacity="0"/></radialGradient>' +
      '<radialGradient id="b" cx="0.86" cy="0.92" r="0.5"><stop offset="0" stop-color="#3a2f52" stop-opacity="0.45"/><stop offset="1" stop-color="#3a2f52" stop-opacity="0"/></radialGradient>' +
      "</defs>" +
      '<rect width="100%" height="100%" fill="url(#g)"/><rect width="100%" height="100%" fill="url(#a)"/><rect width="100%" height="100%" fill="url(#b)"/>' +
      "</svg>";
    return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
  }

  function readPanelColor() {
    const panel = document.querySelector(".settings-panel");
    if (!panel) return [0.1, 0.1, 0.12, 1];
    const m = String(getComputedStyle(panel).backgroundColor || "").match(
      /rgba?\(([^)]+)\)/,
    );
    if (!m) return [0.1, 0.1, 0.12, 1];
    const p = m[1]
      .split(/[\s,/]+/)
      .filter(Boolean)
      .map(parseFloat);
    if (p.length < 3) return [0.1, 0.1, 0.12, 1];
    return [p[0] / 255, p[1] / 255, p[2] / 255, 1];
  }

  function resizeEngine() {
    if (!engine) return;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    engine.resize(window.innerWidth, window.innerHeight, dpr);
    engine.loadWallpaper(buildWallpaper(window.innerWidth, window.innerHeight));
  }

  function ensureEngine() {
    if (engine) return;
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
    engine = new window.GlassEngine.GlassEngine(canvas, {
      alpha: true,
      premultipliedAlpha: true,
    });
    resizeEngine();
    window.addEventListener("resize", () => {
      if (engine) resizeEngine();
    });
  }

  function stopFrame() {
    if (rafId) {
      cancelAnimationFrame(rafId);
      rafId = 0;
    }
  }
  function destroyComp() {
    stopFrame();
    if (comp) {
      try {
        comp.destroy();
      } catch (_e) {}
      comp = null;
    }
    nativeEl = null;
  }
  function hideOverlay() {
    if (canvas) canvas.style.display = "none";
    if (host) host.style.display = "none";
  }

  function frame() {
    rafId = 0;
    if (!comp || !nativeEl?.isConnected) {
      destroyComp();
      hideOverlay();
      return;
    }
    const r = nativeEl.getBoundingClientRect();
    if (
      r.width < 4 ||
      r.height < 4 ||
      !document.querySelector(".settings-panel")
    ) {
      hideOverlay();
      rafId = requestAnimationFrame(frame);
      return;
    }
    canvas.style.display = "block";
    host.style.display = "block";
    comp.el.style.left = `${r.left + (r.width - 64) / 2}px`;
    comp.el.style.top = `${r.top + (r.height - 28) / 2}px`;
    try {
      const els = comp.buildRender();
      engine.render(els, {
        wallpaperSize: [window.innerWidth, window.innerHeight],
        overlay: true,
      });
    } catch (e) {
      window.__classicToggleErr = String(e?.stack || e);
    }
    rafId = requestAnimationFrame(frame);
  }

  function setup(sw) {
    if (nativeEl === sw && comp) return;
    destroyComp();
    nativeEl = sw;
    ensureEngine();
    const C = window.Components;
    const ctx = {
      host: host,
      engine: engine,
      engineTop: null,
      dpr: 1,
      isLight: () => false,
      haptic: () => {},
    };
    comp = new C.LiquidToggle(ctx, {
      selected: sw.getAttribute("aria-checked") === "true",
      width: 64,
      z: 11,
      inCard: true,
      cardColor: readPanelColor(),
      onChange: (v) => {
        const cur =
          nativeEl && nativeEl.getAttribute("aria-checked") === "true";
        if (nativeEl && cur !== v) nativeEl.click();
      },
    });
    canvas.style.display = "block";
    host.style.display = "block";
    if (!rafId) rafId = requestAnimationFrame(frame);
  }

  function scan() {
    if (window.__BDG_THEME__ !== "classic") return;
    const sw = document.querySelector(".settings-panel .lg-exp-switch");
    if (!sw) {
      if (comp) destroyComp();
      hideOverlay();
      return;
    }
    if (sw === nativeEl && comp) return;
    if (setupPending) return;
    setupPending = true;
    ensureLoaded()
      .then(() => {
        setupPending = false;
        if (!sw.isConnected || window.__BDG_THEME__ !== "classic") return;
        setup(sw);
      })
      .catch((e) => {
        setupPending = false;
        document.documentElement.classList.add("bdg-glass-failed");
        window.__classicToggleErr = String(e?.stack || e);
      });
  }

  setInterval(scan, 150);
  scan();
})();
