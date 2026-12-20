import { afterEach, describe, expect, it } from "vitest";
import { buildGlassWallpaper, extractCssUrl } from "./runtime";

afterEach(() => {
  document.documentElement.removeAttribute("style");
  document.documentElement.classList.remove("dark");
});

describe("extractCssUrl", () => {
  it("unwraps quoted and unquoted url() values", () => {
    expect(extractCssUrl('url("data:image/png;base64,abc")')).toBe(
      "data:image/png;base64,abc",
    );
    expect(extractCssUrl("url('C:/tmp/bg.png')")).toBe("C:/tmp/bg.png");
    expect(extractCssUrl("url(data:image/png;base64,abc)")).toBe(
      "data:image/png;base64,abc",
    );
    expect(extractCssUrl("none")).toBeNull();
  });
});

describe("buildGlassWallpaper", () => {
  it("follows the active theme background and accent tokens", () => {
    document.documentElement.classList.add("dark");
    document.documentElement.style.setProperty("--bdg-bg", "#102030");
    document.documentElement.style.setProperty("--bdg-accent-rgb", "255 0 0");
    const svg = decodeURIComponent(
      buildGlassWallpaper(64, 32).split(",")[1] ?? "",
    );
    expect(svg).toContain('stop-color="#102030"');
    expect(svg).toContain('stop-color="#ff0000"');
  });
});
