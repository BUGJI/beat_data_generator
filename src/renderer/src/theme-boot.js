import "./theme-boot.css";
import {
  detectBootLocale,
  experimentalStrings,
  LOCALE_STORAGE_KEY,
  parseRestoreFlag,
  THEME_MODE_KEY as MODE_KEY,
  THEME_RESTORE_KEY as RESTORE_KEY,
} from "./theme-boot-core";
(() => {
  let mode = "glass";
  try {
    if (localStorage.getItem(MODE_KEY) === "classic") mode = "classic";
  } catch (_e) {}
  const html = document.documentElement;
  html.setAttribute("data-bdg-theme", mode);
  window.__BDG_THEME__ = mode;

  let switching = false;

  function bootLocale() {
    let saved = null;
    try {
      saved = localStorage.getItem(LOCALE_STORAGE_KEY);
    } catch (_e) {}
    return detectBootLocale(saved, String(navigator.language || ""));
  }
  function strings() {
    return experimentalStrings(bootLocale());
  }
  function supportsWebGL2() {
    try {
      const canvas = document.createElement("canvas");
      const gl = canvas.getContext("webgl2");
      if (!gl) return false;
      gl.getExtension("WEBGL_lose_context")?.loseContext();
      return true;
    } catch (_e) {
      return false;
    }
  }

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
            createdAt: Date.now(),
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
    if (next === "glass" && !supportsWebGL2()) {
      switching = false;
      try {
        window.alert(strings().webglUnavailable);
      } catch (_e) {}
      return;
    }
    saveBeforeReload().then((ok) => {
      if (!ok) {
        // Never reload away unsaved edits just because the snapshot failed.
        switching = false;
        console.error("[theme] recovery snapshot failed; theme unchanged");
        try {
          window.alert(strings().saveFailed);
        } catch (_e) {}
        return;
      }
      try {
        localStorage.setItem(MODE_KEY, next);
      } catch (_e) {}
      location.assign("./index.html");
    });
  }

  /* ---- 2. seamless restore after the reload that swaps the theme ---- */
  function clearRestoreFlag() {
    try {
      localStorage.removeItem(RESTORE_KEY);
    } catch (_e) {}
  }
  function readRestoreFlag() {
    let raw = null;
    try {
      raw = localStorage.getItem(RESTORE_KEY);
    } catch (_e) {
      return null;
    }
    if (!raw) return null;
    const flag = parseRestoreFlag(raw, Date.now());
    if (!flag) clearRestoreFlag();
    return flag;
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
        clearRestoreFlag();
        return;
      }
      const rec = document.querySelector(".mask .panel[data-recovery-prompt]");
      if (!clicked) {
        if (rec) {
          const restore =
            rec.querySelector("[data-recovery-action='restore']") ||
            rec.querySelector(".foot button:last-of-type");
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
        if (Date.now() - afterClickAt > 10000) {
          clearInterval(timer);
          clearRestoreFlag();
        }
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
  function applyExperimentalText(wrap) {
    const s = strings();
    const title = wrap.querySelector(".lg-exp-title");
    const label = wrap.querySelector(".lg-exp-label");
    const sw = wrap.querySelector(".lg-exp-switch");
    if (title && title.textContent !== s.section) title.textContent = s.section;
    if (label && label.textContent !== s.label) label.textContent = s.label;
    if (sw) {
      if (sw.getAttribute("aria-label") !== s.label)
        sw.setAttribute("aria-label", s.label);
      const checked = mode === "glass" ? "true" : "false";
      if (sw.getAttribute("aria-checked") !== checked)
        sw.setAttribute("aria-checked", checked);
      const tip = mode === "glass" ? s.disableTip : s.enableTip;
      if (sw.title !== tip) sw.title = tip;
    }
  }
  function buildExperimentalGroup() {
    const wrap = document.createElement("div");
    wrap.id = "lg-experimental-group";
    wrap.className = "lg-exp-group";
    wrap.innerHTML =
      '<div class="lg-exp-title"></div>' +
      '<div class="lg-exp-row">' +
      '<span class="lg-exp-icon" aria-hidden="true">' +
      dropletSvg() +
      "</span>" +
      '<span class="lg-exp-label"></span>' +
      '<button type="button" class="liquid-switch lg-exp-switch" role="switch"></button>' +
      "</div>";
    applyExperimentalText(wrap);
    const sw = wrap.querySelector(".lg-exp-switch");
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
        if (existing.classList.contains("lg-exp-in-sidebar") !== verticalNav)
          existing.classList.toggle("lg-exp-in-sidebar", verticalNav);
        applyExperimentalText(existing);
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
    setInterval(ensureExperimentalUI, 1000);
  }
  if (document.readyState === "loading")
    document.addEventListener("DOMContentLoaded", start);
  else start();
})();
