import "./theme-boot.css";
import {
  buildRestoreFlag,
  detectWebGL2,
  parseRestoreFlag,
  projectCountsMatch,
  readStoredThemeMode,
  type RestoreFlag,
  type RestoreProjectSnapshot,
  THEME_RESTORE_KEY as RESTORE_KEY,
  type ThemeMode,
  writeStoredThemeMode,
} from "./theme-boot-core";

export type ThemeSwitchResult =
  | "switched"
  | "busy"
  | "webgl-unavailable"
  | "save-failed"
  | "recovery-pending";

interface ProjectState extends RestoreProjectSnapshot {
  name?: string;
  baseBpm?: number;
  offsetMs?: number;
  beatsPerBar?: number;
  gridDiv?: number;
  audioName?: string;
  audioMd5?: string;
  audioPath?: string | null;
  bpmLocked?: boolean;
  bpmPoints?: unknown[];
  markers?: unknown[];
  notes?: unknown[];
  tracks?: unknown[];
  projectPath?: string | null;
  dirty?: boolean;
}

interface VueAppGlobal {
  config?: {
    globalProperties?: {
      $pinia?: {
        state?: { value?: { project?: ProjectState | null } };
      };
    };
  };
}

// Apply the persisted mode synchronously before the UI mounts so CSS tokens
// and the classic toggle can rely on the attribute during first paint.
const activeMode: ThemeMode = readStoredThemeMode();
document.documentElement.setAttribute("data-bdg-theme", activeMode);
window.__BDG_THEME__ = activeMode;

// A variant page can outlive the stored mode (HMR reload, direct reload, or a
// navigation that raced the preference write). Keep the document in sync with
// the persisted variant so the glass layer never keeps running in classic mode
// (and vice versa).
const variantPath = location.pathname;
if (
  (activeMode === "classic" && /\/glass\.html$/.test(variantPath)) ||
  (activeMode === "glass" && /\/classic\.html$/.test(variantPath))
) {
  location.replace(
    activeMode === "classic" ? "./classic.html" : "./glass.html",
  );
}

let switching = false;

function getProjectState(): ProjectState | null {
  const appEl = document.querySelector<
    HTMLElement & { __vue_app__?: VueAppGlobal }
  >("#app");
  const pinia = appEl?.__vue_app__?.config?.globalProperties?.$pinia;
  return pinia?.state?.value?.project ?? null;
}

function buildProjectDoc(p: ProjectState): Record<string, unknown> {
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
    markers: (p.markers || []).slice().sort((a, b) => {
      const beatA = (a as { beat?: number })?.beat ?? 0;
      const beatB = (b as { beat?: number })?.beat ?? 0;
      return beatA - beatB;
    }),
    bpmPoints: (p.bpmPoints || []).slice().sort((a, b) => {
      const beatA = (a as { beat?: number })?.beat ?? 0;
      const beatB = (b as { beat?: number })?.beat ?? 0;
      return beatA - beatB;
    }),
    notes: p.notes,
  };
}

function clearRestoreFlag(): void {
  try {
    localStorage.removeItem(RESTORE_KEY);
  } catch {
    /* storage may be unavailable */
  }
}

/**
 * Save the current project as a recovery snapshot and mark it for automatic
 * restore after a reload / window recreation (theme switch and title-bar
 * frame changes both use this handoff).
 */
export async function saveProjectSnapshotForReload(): Promise<boolean> {
  return new Promise((resolve) => {
    const p = getProjectState();
    const api = window.api;
    if (!p || !api || typeof api.writeRecovery !== "function") {
      resolve(true);
      return;
    }
    let snapshot: {
      savedAt: string;
      projectPath: null;
      audioPath: string | null;
      content: string;
    };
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
        JSON.stringify(buildRestoreFlag(p, Date.now())),
      );
    } catch {
      /* storage may be unavailable; restore flag is best-effort */
    }
    Promise.resolve(api.writeRecovery(snapshot)).then(
      (ok) => {
        if (ok === false) clearRestoreFlag();
        resolve(ok !== false);
      },
      () => {
        clearRestoreFlag();
        resolve(false);
      },
    );
  });
}

/** Drop a reload handoff that did not end up recreating the window. */
export function discardReloadHandoff(): void {
  clearRestoreFlag();
  try {
    const api = window.api;
    if (api && typeof api.clearRecovery === "function") {
      void api.clearRecovery();
    }
  } catch {
    /* best-effort cleanup */
  }
}

/** Trigger a theme switch + recovery snapshot; the caller localizes failures. */
export async function requestThemeSwitch(): Promise<ThemeSwitchResult> {
  if (switching) return "busy";
  const next: ThemeMode = activeMode === "glass" ? "classic" : "glass";
  if (next === "glass" && !detectWebGL2()) return "webgl-unavailable";
  // Never overwrite a crash-recovery snapshot the user has not answered yet.
  if (document.querySelector("[data-recovery-prompt]"))
    return "recovery-pending";
  switching = true;
  const ok = await saveProjectSnapshotForReload();
  if (!ok) {
    switching = false;
    console.error("[theme] recovery snapshot failed; theme unchanged");
    return "save-failed";
  }
  writeStoredThemeMode(next);
  location.assign(next === "glass" ? "./glass.html" : "./classic.html");
  return "switched";
}

function readRestoreFlag(): RestoreFlag | null {
  let raw: string | null = null;
  try {
    raw = localStorage.getItem(RESTORE_KEY);
  } catch {
    return null;
  }
  if (!raw) return null;
  const flag = parseRestoreFlag(raw, Date.now());
  if (!flag) clearRestoreFlag();
  return flag;
}

function startAutoRestore(): void {
  const flag = readRestoreFlag();
  if (!flag) return;
  const startedAt = Date.now();
  let clicked = false;
  let afterClickAt = 0;
  const timer = window.setInterval(() => {
    if (Date.now() - startedAt > 15000) {
      window.clearInterval(timer);
      clearRestoreFlag();
      return;
    }
    const rec = document.querySelector(".mask .panel[data-recovery-prompt]");
    if (!clicked) {
      if (rec) {
        const restore =
          rec.querySelector("[data-recovery-action='restore']") ||
          rec.querySelector(".foot button:last-of-type");
        if (restore instanceof HTMLElement) {
          restore.click();
          clicked = true;
          afterClickAt = Date.now();
        }
      }
      return;
    }
    if (rec) return;
    if (Date.now() - afterClickAt < 450) return;
    const p = getProjectState();
    if (!p) return;
    if (!projectCountsMatch(flag, p)) {
      if (Date.now() - afterClickAt > 10000) {
        window.clearInterval(timer);
        clearRestoreFlag();
      }
      return;
    }
    if (flag.projectPath) p.projectPath = flag.projectPath;
    p.dirty = flag.dirty === true;
    if (window.api && typeof window.api.clearRecovery === "function") {
      try {
        window.api.clearRecovery();
      } catch {
        /* best-effort cleanup */
      }
    }
    clearRestoreFlag();
    window.clearInterval(timer);
  }, 80);
}

function start(): void {
  startAutoRestore();
}

if (document.readyState === "loading") {
  document.addEventListener("DOMContentLoaded", start, { once: true });
} else {
  start();
}
