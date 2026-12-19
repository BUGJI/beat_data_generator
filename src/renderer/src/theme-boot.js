import "./theme-boot.css";
(() => {
  const MODE_KEY = "bdg.theme.mode";
  const RESTORE_KEY = "bdg.theme.restore";
  let mode = "glass";
  try {
    if (localStorage.getItem(MODE_KEY) === "classic") mode = "classic";
  } catch (_e) {}
  const html = document.documentElement;
  html.setAttribute("data-bdg-theme", mode);
  window.__BDG_THEME__ = mode;

  let switching = false;

  function getPinia() {
    const appEl = document.querySelector("#app");
    const app = appEl?.__vue_app__;
    return app?.config?.globalProperties?.$pinia;
  }
  function projectState() {
    const pinia = getPinia();
    const state = pinia?.state?.value;
    return state?.project || null;
  }
  function buildProjectDoc(p) {
    return {
      app: "beat-data-generator",
      version: 2,
      name: p.name,
      baseBpm: p.baseBpm,
      offsetMs: p.offsetMs,
      beatsPerBar: p.beatsPerBar,
      gridDiv: p.gridDiv,
      audioName: p.audioName,
      audioMd5: p.audioMd5,
      bpmLocked: p.bpmLocked === true,
      tracks: p.tracks,
      markers: (p.markers || []).slice().sort((a, b) => a.beat - b.beat),
      bpmPoints: (p.bpmPoints || []).slice().sort((a, b) => a.beat - b.beat),
      notes: p.notes,
    };
  }

  function saveBeforeReload() {
    return new Promise((resolve) => {
      const p = projectState();
      const api = window.api;
      if (!p || !api || typeof api.writeRecovery !== "function") {
        resolve(true);
        return;
      }
      let snapshot = null;
      try {
        snapshot = {
          savedAt: new Date().toISOString(),
          projectPath: null,
          audioPath: p.audioPath || null,
          content: JSON.stringify(buildProjectDoc(p), null, 2),
        };
      } catch (e) {
        console.error("[theme] project serialization failed", e);
        resolve(false);
        return;
      }
      try {
        localStorage.setItem(
          RESTORE_KEY,
          JSON.stringify({
            projectPath: p.projectPath || null,
            dirty: p.dirty === true,
            name: p.name || "",
            bpm: (p.bpmPoints || []).length,
            markers: (p.markers || []).length,
            notes: (p.notes || []).length,
            tracks: (p.tracks || []).length,
          }),
        );
      } catch (_e) {}
      Promise.resolve(api.writeRecovery(snapshot)).then(
        (ok) => {
          if (ok === false) {
            try {
              localStorage.removeItem(RESTORE_KEY);
            } catch (_e) {}
          }
          resolve(ok !== false);
        },
        () => {
          try {
            localStorage.removeItem(RESTORE_KEY);
          } catch (_e) {}
          resolve(false);
        },
      );
    });
  }

  function switchTheme() {
    if (switching) return;
    switching = true;
    const next = mode === "glass" ? "classic" : "glass";
    saveBeforeReload().then(() => {
      try {
        localStorage.setItem(MODE_KEY, next);
      } catch (_e) {}
      location.assign("./index.html");
    });
  }

  /* ---- 2. seamless restore after the reload that swaps the theme ---- */
  function readRestoreFlag() {
    try {
      const raw = localStorage.getItem(RESTORE_KEY);
      if (!raw) return null;
      const v = JSON.parse(raw);
      return v && typeof v === "object" ? v : null;
    } catch (_e) {
      return null;
    }
  }
  function clearRestoreFlag() {
    try {
      localStorage.removeItem(RESTORE_KEY);
    } catch (_e) {}
  }
  function startAutoRestore() {
    const flag = readRestoreFlag();
    if (!flag) return;
    const startedAt = Date.now();
    let clicked = false;
    let afterClickAt = 0;
    const timer = setInterval(() => {
      if (Date.now() - startedAt > 15000) {
        clearInterval(timer);
        return;
      }
      const dialogs = Array.prototype.slice.call(
        document.querySelectorAll(".mask .panel"),
      );
      let rec = null;
      for (let i = 0; i < dialogs.length; i++) {
        const d = dialogs[i];
        if (d.querySelector(".meta") && d.querySelector(".foot button")) {
          rec = d;
          break;
        }
      }
      if (!clicked) {
        if (rec) {
          const btns = rec.querySelectorAll(".foot button");
          const restore = btns[btns.length - 1];
          if (restore) {
            restore.click();
            clicked = true;
            afterClickAt = Date.now();
          }
        }
        return;
      }
      if (rec) return;
      if (Date.now() - afterClickAt < 450) return;
      const p = projectState();
      if (!p) return;
      const ready =
        (p.bpmPoints || []).length === (flag.bpm || 0) &&
        (p.markers || []).length === (flag.markers || 0) &&
        (p.notes || []).length === (flag.notes || 0) &&
        (p.tracks || []).length === (flag.tracks || 0);
      if (!ready) {
        if (Date.now() - afterClickAt > 10000) clearInterval(timer);
        return;
      }
      if (flag.projectPath) p.projectPath = flag.projectPath;
      p.dirty = flag.dirty === true;
      if (window.api && typeof window.api.clearRecovery === "function") {
        try {
          window.api.clearRecovery();
        } catch (_e) {}
      }
      clearRestoreFlag();
      clearInterval(timer);
    }, 80);
  }

  /* ---- 3. inject the experimental "液态玻璃" setting ---- */
  function dropletSvg() {
    return '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 22a7 7 0 0 0 7-7c0-2-1-3.9-3-5.5s-3.5-4-4-6.5c-.5 2.5-2 4.9-4 6.5C6 11.1 5 13 5 15a7 7 0 0 0 7 7z"/></svg>';
  }
  function buildExperimentalGroup() {
    const wrap = document.createElement("div");
    wrap.id = "lg-experimental-group";
    wrap.className = "lg-exp-group";
    wrap.innerHTML =
      '<div class="lg-exp-title">实验性功能</div>' +
      '<div class="lg-exp-row">' +
      '<span class="lg-exp-icon" aria-hidden="true">' +
      dropletSvg() +
      "</span>" +
      '<span class="lg-exp-label">液态玻璃</span>' +
      '<button type="button" class="liquid-switch lg-exp-switch" role="switch" aria-label="液态玻璃"></button>' +
      "</div>";
    const sw = wrap.querySelector(".lg-exp-switch");
    sw.setAttribute("aria-checked", mode === "glass" ? "true" : "false");
    sw.title =
      mode === "glass" ? "关闭液态玻璃，恢复原版主题" : "开启液态玻璃主题";
    sw.addEventListener("click", (e) => {
      if (e) e.stopPropagation();
      if (switching) return;
      switchTheme();
    });
    const row = wrap.querySelector(".lg-exp-row");
    row.addEventListener("click", (e) => {
      if (e.target === sw || sw.contains(e.target)) return;
      if (switching) return;
      switchTheme();
    });
    return wrap;
  }
  let uiQueued = false;
  function ensureExperimentalUI() {
    if (uiQueued) return;
    uiQueued = true;
    requestAnimationFrame(() => {
      uiQueued = false;
      const panel = document.querySelector(".settings-panel");
      if (!panel) return;
      const navScroll = panel.querySelector(".nav .nav-scroll");
      const navEl = navScroll || panel.querySelector(".nav");
      let verticalNav = false;
      if (navEl) {
        const ncs = getComputedStyle(navEl);
        verticalNav =
          ncs.flexDirection === "column" ||
          ncs.flexDirection === "column-reverse";
      }
      const host = verticalNav
        ? navEl
        : panel.querySelector("main.content") ||
          panel.querySelector(".content");
      if (!host) return;
      const nodes = document.querySelectorAll("#lg-experimental-group");
      let existing = null;
      for (let i = 0; i < nodes.length; i++) {
        if (nodes[i].parentElement === host) existing = nodes[i];
        else nodes[i].remove();
      }
      if (existing) {
        existing.classList.toggle("lg-exp-in-sidebar", verticalNav);
        const sw0 = existing.querySelector(".lg-exp-switch");
        if (sw0)
          sw0.setAttribute("aria-checked", mode === "glass" ? "true" : "false");
        return;
      }
      const g = buildExperimentalGroup();
      if (verticalNav) g.classList.add("lg-exp-in-sidebar");
      host.appendChild(g);
    });
  }

  function start() {
    startAutoRestore();
    ensureExperimentalUI();
    const mo = new MutationObserver(() => {
      ensureExperimentalUI();
    });
    mo.observe(document.body, { childList: true, subtree: true });
    window.addEventListener("resize", ensureExperimentalUI);
    setInterval(ensureExperimentalUI, 400);
  }
  if (document.readyState === "loading")
    document.addEventListener("DOMContentLoaded", start);
  else start();
})();
