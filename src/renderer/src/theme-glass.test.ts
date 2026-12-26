import { afterEach, describe, expect, it } from "vitest";
import { COLORS } from "./metrics";
import { applyTheme, glassThemeSpec, resolveTheme } from "./theme";

function resetRoot(): void {
  const root = document.documentElement;
  root.removeAttribute("style");
  root.removeAttribute("data-bdg-theme");
  root.classList.remove("dark");
}

afterEach(resetRoot);

describe("glassThemeSpec", () => {
  it("uses the shared #38bdf8 default accent for both renderer variants", () => {
    expect(resolveTheme("default", undefined).accent).toBe("#38bdf8");
    expect(resolveTheme("deepspace-vivid", undefined).accent).toBe("#38bdf8");
  });
  it("uses the dedicated glass accent by default and preserves an explicit custom accent", () => {
    const dark = resolveTheme("midnight", undefined);
    expect(glassThemeSpec(dark).accent).toBe("#0088ff");
    expect(glassThemeSpec(dark, { customAccent: true })).toBe(dark);

    const light = resolveTheme("light", { accent: "#ff5500" });
    const glass = glassThemeSpec(light);
    expect(glass.text).not.toBe(light.text);
    expect(glass.bg).not.toBe(light.bg);
    expect(glass.accent).toBe("#0088ff");
    expect(glassThemeSpec(light, { customAccent: true }).accent).toBe(
      "#ff5500",
    );
  });

  it("applyTheme keeps the dark class and dark canvas palette in glass mode", () => {
    document.documentElement.setAttribute("data-bdg-theme", "glass");
    const light = resolveTheme("light", undefined);
    applyTheme(light);
    expect(document.documentElement.classList.contains("dark")).toBe(true);
    expect(COLORS.background).not.toBe(light.bg);
    expect(COLORS.background).toBe(glassThemeSpec(light).bg);
    expect(
      document.documentElement.style.getPropertyValue("--bdg-accent"),
    ).toBe("#0088ff");
  });

  it("applyTheme still switches to the light palette in classic mode", () => {
    const light = resolveTheme("light", undefined);
    applyTheme(light);
    expect(document.documentElement.classList.contains("dark")).toBe(false);
    expect(COLORS.background).toBe(light.bg);
  });
});
