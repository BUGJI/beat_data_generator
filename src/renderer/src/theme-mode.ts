/**
 * Runtime theme-mode helper shared by components that need a small
 * classic/glass branch (skin classes, primitive DOM differences).
 *
 * The mode is applied to `<html data-bdg-theme>` before the app mounts and
 * only changes via a full page reload, so callers may read it once in setup.
 */
export function isGlassTheme(): boolean {
  if (typeof document === "undefined") return false;
  const attr = document.documentElement.getAttribute("data-bdg-theme");
  if (attr) return attr === "glass";
  return typeof window !== "undefined" && window.__BDG_THEME__ === "glass";
}
