import { afterEach, describe, expect, it } from "vitest";
import { isGlassTheme } from "./theme-mode";

afterEach(() => {
  document.documentElement.removeAttribute("data-bdg-theme");
  delete window.__BDG_THEME__;
});

describe("isGlassTheme", () => {
  it("follows the document theme attribute", () => {
    expect(isGlassTheme()).toBe(false);
    document.documentElement.setAttribute("data-bdg-theme", "classic");
    expect(isGlassTheme()).toBe(false);
    document.documentElement.setAttribute("data-bdg-theme", "glass");
    expect(isGlassTheme()).toBe(true);
  });

  it("falls back to the boot global when the attribute is absent", () => {
    window.__BDG_THEME__ = "glass";
    expect(isGlassTheme()).toBe(true);
    window.__BDG_THEME__ = "classic";
    expect(isGlassTheme()).toBe(false);
  });
});
