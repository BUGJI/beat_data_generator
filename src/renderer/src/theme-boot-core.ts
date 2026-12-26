/**
 * Pure helpers for the renderer boot/theme hand-off. Kept framework-free so
 * the boot entry, the runtime, the classic bundle and unit tests share the
 * same rules for mode selection, storage access and recovery snapshots.
 */

export type ThemeMode = "glass" | "classic";

export const THEME_MODE_KEY = "bdg.theme.mode";
export const THEME_RESTORE_KEY = "bdg.theme.restore";

/** A restore flag older than this can no longer belong to a just-finished theme reload. */
export const RESTORE_FLAG_MAX_AGE_MS = 120_000;
const RESTORE_FLAG_CLOCK_SKEW_MS = 5_000;

export interface RestoreFlag {
  createdAt: number;
  projectPath: string | null;
  dirty: boolean;
  name: string;
  bpm: number;
  markers: number;
  notes: number;
  tracks: number;
}

export interface RestoreProjectSnapshot {
  projectPath?: string | null;
  dirty?: boolean;
  name?: string | null;
  bpmPoints?: unknown[];
  markers?: unknown[];
  notes?: unknown[];
  tracks?: unknown[];
}

type StorageReader = Pick<Storage, "getItem">;

function defaultStorage(): Storage | null {
  try {
    return typeof localStorage === "undefined" ? null : localStorage;
  } catch {
    return null;
  }
}

/** Read the persisted theme mode; malformed storage or errors default to classic. */
export function readStoredThemeMode(storage?: StorageReader | null): ThemeMode {
  try {
    const store = storage === undefined ? defaultStorage() : storage;
    return store?.getItem(THEME_MODE_KEY) === "glass" ? "glass" : "classic";
  } catch {
    return "classic";
  }
}

/** Persist the theme mode, ignoring storage failures. */
export function writeStoredThemeMode(
  mode: ThemeMode,
  storage?: Pick<Storage, "setItem"> | null,
): void {
  try {
    const store = storage === undefined ? defaultStorage() : storage;
    store?.setItem(THEME_MODE_KEY, mode);
  } catch {
    /* storage may be unavailable; the current launch still uses the mode */
  }
}

/**
 * Decide which variant the selector page should load. Production falls back to
 * the classic bundle when WebGL2 is unavailable; dev keeps serving the current
 * glass source. A user-selected classic mode is always honoured.
 */
export function resolveBootMode(
  requested: ThemeMode,
  options: { dev: boolean; webgl2: boolean },
): ThemeMode {
  if (requested === "classic") return "classic";
  if (!options.dev && !options.webgl2) return "classic";
  return "glass";
}

/** Mode used by auxiliary pages (welcome window) that cannot load a fallback bundle. */
export function resolveUsableThemeMode(
  requested: ThemeMode,
  webgl2: boolean,
): ThemeMode {
  return requested === "classic" || !webgl2 ? "classic" : "glass";
}

export function detectWebGL2(): boolean {
  try {
    const canvas = document.createElement("canvas");
    const gl = canvas.getContext("webgl2");
    if (!gl) return false;
    gl.getExtension("WEBGL_lose_context")?.loseContext();
    return true;
  } catch {
    return false;
  }
}

function count(v: unknown): number {
  return typeof v === "number" && Number.isFinite(v) && v >= 0
    ? Math.floor(v)
    : 0;
}

function arrayCount(v: unknown): number {
  return Array.isArray(v) ? v.length : 0;
}

/** Build the lightweight description shown/checked after a theme reload. */
export function buildRestoreFlag(
  project: RestoreProjectSnapshot,
  now: number = Date.now(),
): RestoreFlag {
  return {
    createdAt: now,
    projectPath:
      typeof project.projectPath === "string" && project.projectPath
        ? project.projectPath
        : null,
    dirty: project.dirty === true,
    name: typeof project.name === "string" ? project.name : "",
    bpm: arrayCount(project.bpmPoints),
    markers: arrayCount(project.markers),
    notes: arrayCount(project.notes),
    tracks: arrayCount(project.tracks),
  };
}

/** Whether the restored project has adopted all data described by the flag. */
export function projectCountsMatch(
  flag: Pick<RestoreFlag, "bpm" | "markers" | "notes" | "tracks">,
  project: RestoreProjectSnapshot | null | undefined,
): boolean {
  if (!project) return false;
  return (
    arrayCount(project.bpmPoints) === flag.bpm &&
    arrayCount(project.markers) === flag.markers &&
    arrayCount(project.notes) === flag.notes &&
    arrayCount(project.tracks) === flag.tracks
  );
}

/**
 * Parse `bdg.theme.restore`. Returns null for missing, malformed or stale
 * flags; callers use that to also clear the stale key so a later unrelated
 * crash-recovery prompt is never auto-confirmed.
 */
export function parseRestoreFlag(
  raw: string | null,
  now: number,
  maxAgeMs = RESTORE_FLAG_MAX_AGE_MS,
): RestoreFlag | null {
  if (!raw) return null;
  try {
    const v = JSON.parse(raw) as Record<string, unknown> | null;
    if (!v || typeof v !== "object") return null;
    const createdAt = typeof v.createdAt === "number" ? v.createdAt : NaN;
    if (!Number.isFinite(createdAt)) return null;
    const age = now - createdAt;
    if (age < -RESTORE_FLAG_CLOCK_SKEW_MS || age > maxAgeMs) return null;
    return {
      createdAt,
      projectPath: typeof v.projectPath === "string" ? v.projectPath : null,
      dirty: v.dirty === true,
      name: typeof v.name === "string" ? v.name : "",
      bpm: count(v.bpm),
      markers: count(v.markers),
      notes: count(v.notes),
      tracks: count(v.tracks),
    };
  } catch {
    return null;
  }
}
