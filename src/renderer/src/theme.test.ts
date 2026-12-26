// @vitest-environment node
import { describe, it, expect } from "vitest";
import {
  CONTRAST_WARN,
  THEME_PRESETS,
  contrastRatio,
  decodeTheme,
  encodeTheme,
  hexToRgb,
  presetById,
  resolveTheme,
  rgbTriple,
  themeContrastIssues,
  type ThemeOverrides,
  type ThemeSpec,
} from "./theme";

describe("hexToRgb / rgbTriple", () => {
  it("parses 6-digit and shorthand hex", () => {
    expect(hexToRgb("#ffffff")).toEqual({ r: 255, g: 255, b: 255 });
    expect(hexToRgb("#000")).toEqual({ r: 0, g: 0, b: 0 });
    expect(hexToRgb("abc")).toEqual({ r: 170, g: 187, b: 204 });
  });

  it("falls back to the neutral slate for invalid input", () => {
    expect(hexToRgb("not-a-color")).toEqual({ r: 148, g: 163, b: 184 });
  });

  it("formats as space-separated components", () => {
    expect(rgbTriple("#94a3b8")).toBe("148 163 184");
  });
});

describe("contrastRatio", () => {
  it("is 21 for black on white and 1 for identical colors", () => {
    expect(contrastRatio("#000000", "#ffffff")).toBeCloseTo(21, 1);
    expect(contrastRatio("#ffffff", "#ffffff")).toBeCloseTo(1, 5);
  });

  it("is symmetric", () => {
    expect(contrastRatio("#123456", "#abcdef")).toBeCloseTo(
      contrastRatio("#abcdef", "#123456"),
      10,
    );
  });

  it("accepts shorthand and a missing #", () => {
    expect(contrastRatio("fff", "#FFF")).toBeCloseTo(1, 5);
    expect(contrastRatio("000", "fff")).toBeCloseTo(21, 1);
  });
});

describe("themeContrastIssues", () => {
  it("reports text pairs below the threshold", () => {
    const spec: ThemeSpec = {
      ...resolveTheme("default", undefined),
      text: "#ffffff",
      bg: "#ffffff",
    };
    const issues = themeContrastIssues(spec);
    expect(issues.map((i) => `${i.fg}/${i.bg}`)).toContain("text/bg");
    expect(issues.every((i) => i.ratio < CONTRAST_WARN)).toBe(true);
  });

  it("returns no issues for a high-contrast black/white spec", () => {
    const base = resolveTheme("default", undefined);
    const spec: ThemeSpec = {
      ...base,
      bg: "#000000",
      panel: "#000000",
      laneBpmBg: "#000000",
      text: "#ffffff",
      textDim: "#ffffff",
      accent: "#ffffff",
      accent2: "#ffffff",
      danger: "#ffffff",
      amber: "#ffffff",
      bpm: "#ffffff",
      bpmPointSelected: "#ffffff",
    };
    expect(themeContrastIssues(spec)).toEqual([]);
  });
});

describe("theme presets", () => {
  it("uses unique ids", () => {
    const ids = THEME_PRESETS.map((p) => p.id);
    expect(new Set(ids).size).toBe(ids.length);
  });

  it("passes the contrast check for every preset", () => {
    for (const preset of THEME_PRESETS) {
      expect(
        themeContrastIssues(preset.spec).map((i) => `${i.fg}/${i.bg}`),
        preset.id,
      ).toEqual([]);
    }
  });
});

describe("theme codes", () => {
  it("round-trips a preset and its overrides", () => {
    const overrides: ThemeOverrides = { accent: "#ff8800", bg: "#010203" };
    const code = encodeTheme("midnight", overrides);
    expect(code.startsWith("BDG1-")).toBe(true);
    const decoded = decodeTheme(code);
    expect(decoded).not.toBeNull();
    expect(decoded?.presetId).toBe("midnight");
    expect(decoded?.overrides).toEqual(overrides);
  });

  it("normalizes shorthand hex and drops invalid values", () => {
    const code = encodeTheme("default", {
      accent: "#abc",
      danger: "not-a-color",
    } as ThemeOverrides);
    expect(decodeTheme(code)?.overrides).toEqual({ accent: "#aabbcc" });
  });

  it("falls back to the default preset for an unknown preset id", () => {
    const decoded = decodeTheme(encodeTheme("does-not-exist", {}));
    expect(decoded?.presetId).toBe("default");
  });

  it("keeps codes valid across preset reordering", () => {
    // "deepspace-vivid" was published at index 11; it now displays second but
    // must still decode from its original index.
    expect(decodeTheme("BDG1-AQsA")?.presetId).toBe("deepspace-vivid");
    const decoded = decodeTheme(encodeTheme("deepspace-vivid", {}));
    expect(decoded?.presetId).toBe("deepspace-vivid");
  });

  it("maps the retired light-vivid preset to light", () => {
    // Index 10 in the original list was light-vivid; old codes resolve to the
    // surviving light preset.
    expect(decodeTheme("BDG1-AQoA")?.presetId).toBe("light");
    expect(presetById("light-vivid")?.id).toBe("light");
    expect(decodeTheme(encodeTheme("light-vivid", {}))?.presetId).toBe("light");
  });

  it("rejects malformed codes", () => {
    expect(decodeTheme("")).toBeNull();
    expect(decodeTheme("nope")).toBeNull();
    expect(decodeTheme("BDG1-!!!!")).toBeNull();
  });
});
