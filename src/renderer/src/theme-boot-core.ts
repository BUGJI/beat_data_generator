import type { Locale } from "./i18n/locale";

/**
 * Pure helpers for the renderer boot/theme hand-off. Kept framework-free so
 * the plain-JS boot script, the classic bundle and unit tests can share the
 * same rules for locale wording and recovery-snapshot freshness.
 */

export const THEME_MODE_KEY = "bdg.theme.mode";
export const THEME_RESTORE_KEY = "bdg.theme.restore";
export const LOCALE_STORAGE_KEY = "bdg-locale";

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

export interface ExperimentalStrings {
  section: string;
  label: string;
  enableTip: string;
  disableTip: string;
  saveFailed: string;
  webglUnavailable: string;
}

const STRINGS: Record<Locale, ExperimentalStrings> = {
  zh: {
    section: "实验性功能",
    label: "液态玻璃",
    enableTip: "开启液态玻璃主题",
    disableTip: "关闭液态玻璃，恢复原版主题",
    saveFailed: "无法保存当前工程快照，已取消切换主题。",
    webglUnavailable: "当前环境不支持 WebGL2，无法启用液态玻璃主题。",
  },
  en: {
    section: "Experimental",
    label: "Liquid Glass",
    enableTip: "Enable the Liquid Glass theme",
    disableTip: "Turn off Liquid Glass and restore the classic theme",
    saveFailed:
      "Could not save a recovery snapshot of the current project, so the theme was not switched.",
    webglUnavailable:
      "WebGL2 is not available in this environment, so the Liquid Glass theme cannot be enabled.",
  },
  ko: {
    section: "실험적 기능",
    label: "리퀴드 글라스",
    enableTip: "리퀴드 글라스 테마 켜기",
    disableTip: "리퀴드 글라스를 끄고 기본 테마로 되돌리기",
    saveFailed:
      "현재 프로젝트의 복구 스냅샷을 저장하지 못해 테마를 전환하지 않았습니다.",
    webglUnavailable:
      "이 환경에서는 WebGL2를 사용할 수 없어 리퀴드 글라스 테마를 켤 수 없습니다.",
  },
};

/** Resolve the persisted/app locale before vue-i18n has mounted. */
export function detectBootLocale(
  saved: string | null,
  navLanguage: string,
): Locale {
  if (saved === "zh" || saved === "en" || saved === "ko") return saved;
  const lang = navLanguage.toLowerCase();
  if (lang.startsWith("zh")) return "zh";
  if (lang.startsWith("ko")) return "ko";
  return "en";
}

export function experimentalStrings(locale: Locale): ExperimentalStrings {
  return STRINGS[locale] || STRINGS.en;
}

function count(v: unknown): number {
  return typeof v === "number" && Number.isFinite(v) && v >= 0
    ? Math.floor(v)
    : 0;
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
