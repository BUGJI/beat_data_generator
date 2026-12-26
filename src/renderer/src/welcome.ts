import type { RecentProject } from "@shared/ipc";
import type { SettingsData } from "@shared/settings";
import {
  buildCssVars,
  isLightColor,
  resolveTheme,
  type ThemeOverrides,
} from "@shared/theme";
// Default theme/layout tokens for the standalone window (same source as the
// main renderer), then the bundled fonts.
import "./styles/theme-tokens.css";
import "@fontsource-variable/inter";
import "@fontsource-variable/noto-sans-sc";
import { detectLocale, resolveLocale, type Locale } from "./i18n/locale";
import { glassThemeSpec } from "./theme";
import { welcomeText } from "./i18n/welcomeMessages";
import { initWelcomeGlass, type WelcomeGlassController } from "./welcome-glass";
import {
  detectWebGL2,
  THEME_MODE_KEY,
  readStoredThemeMode,
  resolveUsableThemeMode,
} from "./theme-boot-core";

function basename(p: string): string {
  return p.split(/[\\/]/).pop() || p;
}

const listEl = document.getElementById("list")!;

/**
 * The welcome window is a separate, vue-i18n-free entry: its few strings come
 * from `welcomeMessages` and are applied to `[data-i18n]` elements.
 */
let activeLocale: Locale = detectLocale();

function applyLocale(loc: Locale): void {
  activeLocale = loc;
  document.documentElement.lang = loc;
  for (const el of document.querySelectorAll<HTMLElement>("[data-i18n]")) {
    const key = el.dataset.i18n;
    if (key) el.textContent = welcomeText(key, loc);
  }
}

/**
 * First-paint theme handed over by the main process through the page query.
 * Applied synchronously so a light theme never flashes the dark default while
 * `getSettings()` is still in flight.
 */
function applyThemeSeed(): void {
  const params = new URLSearchParams(location.search);
  const raw = params.get("theme");
  if (!raw) return;
  try {
    const vars = JSON.parse(raw) as Record<string, string>;
    const root = document.documentElement;
    for (const [name, value] of Object.entries(vars)) {
      if (typeof value === "string") root.style.setProperty(name, value);
    }
    root.classList.toggle("dark", params.get("light") !== "1");
  } catch {
    // A malformed/short query just falls through to the async settings path.
  }
}

/** Paint the user's theme + the appearance knobs the welcome page uses. */
function applyThemeFromSettings(s: SettingsData): void {
  let spec = resolveTheme(s.themePreset, s.themeOverrides as ThemeOverrides);
  if (glassMode) {
    spec = glassThemeSpec(spec, {
      customAccent:
        s.themeOverrides?.accent != null && s.themeOverrides.accent !== "",
    });
  }
  const root = document.documentElement;
  for (const [name, value] of Object.entries(buildCssVars(spec))) {
    root.style.setProperty(name, value);
  }
  root.style.setProperty("--bdg-radius", `${s.uiRadius}px`);
  root.style.setProperty("--bdg-panel-alpha", `${s.surfaceOpacity / 100}`);
  root.style.setProperty("--bdg-font-scale", `${s.uiFontScale / 100}`);
  root.style.setProperty("--bdg-shadow", `rgba(0, 0, 0, ${s.uiShadow / 100})`);
  root.classList.toggle("dark", !isLightColor(spec.bg));
}

function openPath(p: string): void {
  window.api.welcomeAction({ type: "recent", path: p });
}

function render(items: RecentProject[]): void {
  listEl.innerHTML = "";
  if (!items.length) {
    const div = document.createElement("div");
    div.className = "empty";
    div.textContent = welcomeText("empty", activeLocale);
    listEl.appendChild(div);
    return;
  }
  for (const item of items) {
    const row = document.createElement("div");
    row.className = glassMode ? "item liquid-glass" : "item";
    // The rows are click targets only; make them real buttons for keyboard and
    // screen-reader users too.
    row.tabIndex = 0;
    row.setAttribute("role", "button");
    const fn = document.createElement("div");
    fn.className = "fn";
    fn.textContent = item.title || basename(item.path);
    const fp = document.createElement("div");
    fp.className = "fp";
    fp.textContent = item.path;
    row.appendChild(fn);
    row.appendChild(fp);
    row.addEventListener("click", () => openPath(item.path));
    row.addEventListener("keydown", (e) => {
      if (e.key !== "Enter" && e.key !== " ") return;
      e.preventDefault();
      openPath(item.path);
    });
    listEl.appendChild(row);
  }
}

document.getElementById("btn-new")!.addEventListener("click", () => {
  window.api.welcomeAction({ type: "new" });
});
document.getElementById("btn-open")!.addEventListener("click", () => {
  window.api.welcomeAction({ type: "open" });
});

const DEFAULT_APP_NAME = "Beat Data Generator";

let welcomeGlass: WelcomeGlassController | null = null;
const glassMode =
  resolveUsableThemeMode(readStoredThemeMode(), detectWebGL2()) === "glass";

// The welcome window can stay open while the main window toggles the theme.
// Follow the persisted mode so both windows agree on glass vs classic.
window.addEventListener("storage", (event) => {
  if (event.key === null || event.key === THEME_MODE_KEY) location.reload();
});

applyThemeSeed();
applyLocale(activeLocale);

// 液态玻璃接管（Transparent Liquid Button）：按钮 + 最近工程行由原版引擎绘制
if (glassMode) {
  welcomeGlass = initWelcomeGlass();
} else {
  for (const el of document.querySelectorAll(".liquid-glass")) {
    el.classList.remove("liquid-glass");
  }
}

void window.api.getRecents().then(render);

void window.api.getSettings().then((s) => {
  applyThemeFromSettings(s);
  applyLocale(resolveLocale(s.locale));
  const name = (s.appName || "").trim() || DEFAULT_APP_NAME;
  const el = document.querySelector<HTMLElement>(".brand .name");
  if (el) el.textContent = name;
  document.title = name;
  welcomeGlass?.refreshTheme();
});
