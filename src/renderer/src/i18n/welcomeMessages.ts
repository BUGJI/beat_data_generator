import type { Locale } from "./locale";

type Entry = { en: string; zh: string; ko: string };

/**
 * Strings for the standalone welcome window. Kept tiny and framework-free so
 * the welcome bundle never pulls in vue-i18n; keys map to `data-i18n` in
 * welcome.html.
 */
export const WELCOME_MESSAGES: Record<string, Entry> = {
  hint: {
    en: "Beat markers · Grid aligned",
    zh: "踩点标记 · 节拍对齐",
    ko: "비트 마커 · 그리드 정렬",
  },
  start: { en: "Quick start", zh: "快速开始", ko: "빠른 시작" },
  newProject: { en: "New Project", zh: "新建工程", ko: "새 프로젝트" },
  openProject: { en: "Open Project…", zh: "打开工程…", ko: "프로젝트 열기…" },
  recent: { en: "Recent projects", zh: "最近工程", ko: "최근 프로젝트" },
  empty: {
    en: "No projects yet",
    zh: "还没有打开过的工程",
    ko: "아직 프로젝트가 없어요",
  },
  foot: {
    en: "Closing this window keeps the main app running.",
    zh: "关闭本窗口不会退出应用，主窗口仍在后台。",
    ko: "이 창을 닫아도 앱은 계속 실행돼요.",
  },
};

export function welcomeText(key: string, loc: Locale): string {
  const entry = WELCOME_MESSAGES[key];
  return entry ? entry[loc] || entry.en : "";
}
