import { describe, it, expect } from "vitest";
import {
  defaultSettings,
  migrateSettings,
  prepareImportedSettings,
  sanitizeSettings,
  SETTINGS_VERSION,
} from "./settings";

describe("defaultSettings", () => {
  it("returns the documented defaults", () => {
    const s = defaultSettings();
    expect(s.closeMode).toBe("ask");
    expect(s.devEnabled).toBe(false);
    expect(s.logToFile).toBe(false);
    expect(s.stretchEngine).toBe("signalsmith");
    expect(s.stretchCacheMb).toBe(256);
    expect(s.followPercent).toBe(90);
    expect(s.followMode).toBe("smooth");
    expect(s.followStepBeats).toBe(1);
    expect(s.beatFx).toEqual({});
    expect(s.autoSave).toBe(true);
    expect(s.autoSaveMinutes).toBe(5);
    expect(s.countInBars).toBe(0);
    expect(s.gridMetronome).toBe(false);
    expect(s.alignDecimals).toBe(2);
    expect(s.alignRounding).toBe("round");
    expect(s.uiZoom).toBe(100);
    expect(s.uiFontScale).toBe(100);
    expect(s.uiBlur).toBe(true);
    expect(s.uiBlurAmount).toBe(3);
    expect(s.uiRadius).toBe(8);
    expect(s.uiShadow).toBe(50);
    expect(s.themePreset).toBe("default");
    expect(s.themeOverrides).toEqual({});
    expect(s.settingsVersion).toBe(0);
    expect(s.marketCacheTtl).toBe("3d");
    expect(s.proxyMode).toBe("system");
    expect(s.githubProxy).toBe(false);
    expect(s.githubProxyHost).toBe("ghfast.top");
    expect(s.backgroundImage).toBe("");
    expect(s.backgroundFit).toBe("cover");
    expect(s.customTitleBar).toBe(false);
    expect(s.titleBarShowAppName).toBe(true);
    expect(s.backgroundDim).toBe(0);
    expect(s.backgroundBlur).toBe(0);
    expect(s.surfaceOpacity).toBe(90);
    expect(s.analysisWindowMinutes).toBe(3);
    expect(s.animEnabled).toBe(true);
    expect(s.followSmooth).toBe(true);
    expect(s.uiMotion).toBe(true);
    expect(s.themeCrossfade).toBe(true);
    expect(s.menuMotion).toBe(true);
    expect(s.beatFxMaster).toBe(true);
    expect(s.beatPulse).toBe(true);
    expect(s.beatFxDensity).toBe("full");
    expect(s.motionSpeed).toBe("normal");
    expect(s.reduceMotion).toBe("system");
    expect(s.defaultGridDiv).toBe(4);
    expect(s.snapByDefault).toBe(true);
    expect(s.magnetByDefault).toBe(true);
    expect(s.magnetThresholdPx).toBe(9);
    expect(s.magnetMarkers).toBe(true);
    expect(s.magnetPlayhead).toBe(true);
    expect(s.magnetLoopEdges).toBe(true);
    expect(s.magnetNotes).toBe(true);
    expect(s.selectAfterPlace).toBe(false);
    expect(s.openCardAfterPlace).toBe(false);
    expect(s.clickEmptyLaneSeeks).toBe(false);
    expect(s.quickPlaceByDefault).toBe(false);
    expect(s.timeAlignByDefault).toBe(false);
    expect(s.nudgeStep).toBe("grid");
    expect(s.pitchFollowByDefault).toBe(true);
    expect(s.defaultRate).toBe(1);
    expect(s.defaultZoom).toBe(90);
    expect(s.wheelZoomStep).toBe(1.25);
    expect(s.wheelSeek).toBe(false);
    expect(s.undoLimit).toBe(100);
    expect(s.metronomeVolume).toBe(85);
    expect(s.beatOverlap).toBe("limit");
    expect(s.beatAccent).toBe(true);
    expect(s.beatAccentGain).toBe(145);
    expect(s.outputProtection).toBe(true);
  });

  it("clamps the analysis window length into 1–60 minutes", () => {
    expect(
      sanitizeSettings({ analysisWindowMinutes: 0 }).analysisWindowMinutes,
    ).toBe(1);
    expect(
      sanitizeSettings({ analysisWindowMinutes: 999 }).analysisWindowMinutes,
    ).toBe(60);
    expect(
      sanitizeSettings({ analysisWindowMinutes: 7 }).analysisWindowMinutes,
    ).toBe(7);
  });

  it("repairs the coincident-click policy and clamps the accent gain", () => {
    expect(sanitizeSettings({ beatOverlap: "stack" }).beatOverlap).toBe(
      "stack",
    );
    expect(sanitizeSettings({ beatOverlap: "nope" }).beatOverlap).toBe("limit");
    expect(sanitizeSettings({ beatAccentGain: 999 }).beatAccentGain).toBe(200);
    expect(sanitizeSettings({ beatAccentGain: 1 }).beatAccentGain).toBe(100);
    expect(sanitizeSettings({ beatAccent: 0 }).beatAccent).toBe(true);
    expect(sanitizeSettings({ outputProtection: 0 }).outputProtection).toBe(
      true,
    );
  });
});

describe("sanitizeSettings", () => {
  it("repairs non-object input into defaults", () => {
    expect(sanitizeSettings(null)).toEqual(defaultSettings());
    expect(sanitizeSettings("x")).toEqual(defaultSettings());
    expect(sanitizeSettings([])).toEqual(defaultSettings());
  });

  it("clamps numeric ranges", () => {
    const high = sanitizeSettings({
      followPercent: 250,
      autoSaveMinutes: 999,
      alignDecimals: 99,
      uiBlurAmount: 99,
      uiRadius: 99,
      uiShadow: 999,
    });
    expect(high.followPercent).toBe(100);
    expect(high.autoSaveMinutes).toBe(60);
    expect(high.alignDecimals).toBe(6);
    expect(high.uiBlurAmount).toBe(24);
    expect(high.uiRadius).toBe(20);
    expect(high.uiShadow).toBe(100);

    const low = sanitizeSettings({ followPercent: -5, autoSaveMinutes: 0 });
    expect(low.followPercent).toBe(0);
    expect(low.autoSaveMinutes).toBe(1);
    expect(sanitizeSettings({ countInBars: 99 }).countInBars).toBe(4);
    expect(sanitizeSettings({ countInBars: -3 }).countInBars).toBe(0);

    const edit = sanitizeSettings({
      defaultGridDiv: 999,
      magnetThresholdPx: 0,
      defaultZoom: 1,
      wheelZoomStep: 9,
      undoLimit: 5,
      defaultRate: 99,
      nudgeStep: "3",
    });
    expect(edit.defaultGridDiv).toBe(64);
    expect(edit.magnetThresholdPx).toBe(4);
    expect(edit.defaultZoom).toBe(6);
    expect(edit.wheelZoomStep).toBe(2);
    expect(edit.undoLimit).toBe(20);
    expect(edit.defaultRate).toBe(4);
    expect(edit.nudgeStep).toBe("grid");
  });

  it("bypasses numeric ranges under free input", () => {
    const s = sanitizeSettings({
      devFreeInput: true,
      followPercent: -5,
      autoSaveMinutes: -3,
      alignDecimals: -2,
    });
    expect(s.followPercent).toBe(-5);
    expect(s.autoSaveMinutes).toBe(-3);
    expect(s.alignDecimals).toBe(-2);
    // the flag must not leak into later parses
    expect(sanitizeSettings({ followPercent: -5 }).followPercent).toBe(0);
  });

  it("falls back for invalid enums and non-boolean flags", () => {
    const s = sanitizeSettings({
      closeMode: "nope",
      alignRounding: "down",
      devEnabled: "yes",
      autoSave: 0,
    });
    expect(s.closeMode).toBe("ask");
    expect(s.alignRounding).toBe("round");
    expect(s.devEnabled).toBe(false);
    expect(s.autoSave).toBe(true);
    expect(s.customTitleBar).toBe(false);
    expect(sanitizeSettings({ customTitleBar: "yes" }).customTitleBar).toBe(
      false,
    );
    expect(sanitizeSettings({ customTitleBar: true }).customTitleBar).toBe(
      true,
    );
    expect(s.titleBarShowAppName).toBe(true);
    expect(
      sanitizeSettings({ titleBarShowAppName: "yes" }).titleBarShowAppName,
    ).toBe(true);
    expect(
      sanitizeSettings({ titleBarShowAppName: true }).titleBarShowAppName,
    ).toBe(true);
  });

  it("validates follow mode and beat-step size", () => {
    expect(sanitizeSettings({ followMode: "step" }).followMode).toBe("step");
    expect(sanitizeSettings({ followMode: "page" }).followMode).toBe("page");
    expect(sanitizeSettings({ followMode: "nope" }).followMode).toBe("smooth");
    expect(sanitizeSettings({ followStepBeats: 2 }).followStepBeats).toBe(2);
    expect(sanitizeSettings({ followStepBeats: 0 }).followStepBeats).toBe(1);
    expect(sanitizeSettings({ followStepBeats: 99 }).followStepBeats).toBe(16);
  });

  it("validates animation preferences", () => {
    expect(sanitizeSettings({ motionSpeed: "fast" }).motionSpeed).toBe("fast");
    expect(sanitizeSettings({ motionSpeed: "turbo" }).motionSpeed).toBe(
      "normal",
    );
    expect(sanitizeSettings({ reduceMotion: "on" }).reduceMotion).toBe("on");
    expect(sanitizeSettings({ reduceMotion: "off" }).reduceMotion).toBe("off");
    expect(sanitizeSettings({ reduceMotion: "nope" }).reduceMotion).toBe(
      "system",
    );
    const s = sanitizeSettings({
      followSmooth: 0,
      themeCrossfade: "no",
      menuMotion: null,
      beatPulse: "yes",
      beatFxMaster: 1,
    });
    expect(s.followSmooth).toBe(true);
    expect(s.themeCrossfade).toBe(true);
    expect(s.menuMotion).toBe(true);
    expect(s.beatPulse).toBe(true);
    expect(s.beatFxMaster).toBe(true);
  });

  it("keeps only known boolean beat effects", () => {
    const s = sanitizeSettings({
      beatFx: {
        laneGlow: true,
        markerFlash: "yes",
        unknownFx: true,
      },
    });
    expect(s.beatFx).toEqual({ laneGlow: true });
    expect(sanitizeSettings({ beatFx: "nope" }).beatFx).toEqual({});
  });

  it("strips unknown keys but keeps known ones", () => {
    const s = sanitizeSettings({
      hacker: true,
      themePreset: "midnight",
    }) as Record<string, unknown>;
    expect("hacker" in s).toBe(false);
    expect(s.themePreset).toBe("midnight");
  });

  it("keeps only string-valued theme overrides", () => {
    const s = sanitizeSettings({
      themeOverrides: { a: "#fff", b: 1, c: null },
    });
    expect(s.themeOverrides).toEqual({ a: "#fff" });
  });

  it("coerces settingsVersion and repairs an empty theme preset", () => {
    const s = sanitizeSettings({ settingsVersion: "2", themePreset: "" });
    expect(s.settingsVersion).toBe(2);
    expect(s.themePreset).toBe("default");
  });

  it("keeps a valid stretch engine and repairs an unknown one", () => {
    expect(
      sanitizeSettings({ stretchEngine: "soundtouch" }).stretchEngine,
    ).toBe("soundtouch");
    expect(sanitizeSettings({ stretchEngine: "nope" }).stretchEngine).toBe(
      "signalsmith",
    );
  });

  it("clamps the stretch cache budget into 32–4096 MB", () => {
    expect(sanitizeSettings({ stretchCacheMb: 1 }).stretchCacheMb).toBe(32);
    expect(sanitizeSettings({ stretchCacheMb: 99999 }).stretchCacheMb).toBe(
      4096,
    );
    expect(sanitizeSettings({ stretchCacheMb: 512 }).stretchCacheMb).toBe(512);
    expect(sanitizeSettings({ stretchCacheMb: "nope" }).stretchCacheMb).toBe(
      256,
    );
  });

  it("validates marketplace cache TTL and proxy settings", () => {
    expect(sanitizeSettings({ marketCacheTtl: "7d" }).marketCacheTtl).toBe(
      "7d",
    );
    expect(sanitizeSettings({ marketCacheTtl: "1y" }).marketCacheTtl).toBe(
      "3d",
    );
    expect(sanitizeSettings({ proxyMode: "env" }).proxyMode).toBe("env");
    expect(sanitizeSettings({ proxyMode: "tor" }).proxyMode).toBe("system");
    expect(sanitizeSettings({ githubProxy: "on" }).githubProxy).toBe(false);
  });

  it("validates background image settings", () => {
    const s = sanitizeSettings({
      backgroundImage: "  C:/pics/bg.png  ",
      backgroundFit: "contain",
      backgroundDim: 999,
      backgroundBlur: -5,
      surfaceOpacity: 5,
    });
    expect(s.backgroundImage).toBe("C:/pics/bg.png");
    expect(s.backgroundFit).toBe("contain");
    expect(s.backgroundDim).toBe(100);
    expect(s.backgroundBlur).toBe(0);
    expect(s.surfaceOpacity).toBe(20);
    expect(sanitizeSettings({ backgroundFit: "nope" }).backgroundFit).toBe(
      "cover",
    );
  });

  it("trims a trailing slash from the gh-proxy host", () => {
    expect(
      sanitizeSettings({ githubProxyHost: "https://ghfast.top/" })
        .githubProxyHost,
    ).toBe("https://ghfast.top");
    expect(sanitizeSettings({ githubProxy: true }).githubProxy).toBe(true);
  });

  it("repairs an invalid gh-proxy host to the built-in fallback", () => {
    expect(
      sanitizeSettings({ githubProxyHost: "gh fast.top" }).githubProxyHost,
    ).toBe("ghfast.top");
    expect(sanitizeSettings({ githubProxyHost: "" }).githubProxyHost).toBe(
      "ghfast.top",
    );
    expect(
      sanitizeSettings({ githubProxyHost: "mirror.example.com:8080" })
        .githubProxyHost,
    ).toBe("mirror.example.com:8080");
  });
});

describe("prepareImportedSettings", () => {
  it("accepts a partial settings file and stamps the current version", () => {
    const imported = prepareImportedSettings({
      uiZoom: 120,
      themePreset: "midnight",
    });
    expect(imported?.uiZoom).toBe(120);
    expect(imported?.themePreset).toBe("midnight");
    expect(imported?.settingsVersion).toBe(SETTINGS_VERSION);
    expect(imported?.devEnabled).toBe(false);
  });

  it("rejects non-objects and files with no known keys", () => {
    expect(prepareImportedSettings(null)).toBeNull();
    expect(prepareImportedSettings("x")).toBeNull();
    expect(prepareImportedSettings([])).toBeNull();
    expect(prepareImportedSettings({})).toBeNull();
    expect(prepareImportedSettings({ hacker: true })).toBeNull();
  });

  it("drops dev flags so numbers cannot bypass their ranges", () => {
    const imported = prepareImportedSettings({
      devEnabled: true,
      devFreeInput: true,
      uiZoom: 10_000,
      alignDecimals: 99,
      followPercent: -5,
    });
    expect(imported?.devEnabled).toBe(false);
    expect(imported?.devFreeInput).toBe(false);
    expect(imported?.uiZoom).toBe(150);
    expect(imported?.alignDecimals).toBe(6);
    expect(imported?.followPercent).toBe(0);
  });

  it("runs the v1 audio migration on imported files", () => {
    const imported = prepareImportedSettings({
      settingsVersion: 1,
      audioAutoBpm: true,
      audioPanel: true,
    });
    expect(imported?.audioAutoBpm).toBe(false);
    expect(imported?.audioPanel).toBe(false);
  });
});

describe("migrateSettings", () => {
  it("resets v1 analysis toggles and stamps the current version", () => {
    const { data, changed } = migrateSettings({
      settingsVersion: 1,
      audioAutoBeats: true,
      audioAutoBpm: true,
      audioLoopDetect: true,
      audioPanel: true,
    });
    expect(changed).toBe(true);
    expect(data.settingsVersion).toBe(SETTINGS_VERSION);
    expect(data.audioAutoBpm).toBe(false);
    expect(data.audioAutoBeats).toBe(false);
    expect(data.audioLoopDetect).toBe(false);
    expect(data.audioPanel).toBe(false);
  });

  it("reports no change when already at the current version", () => {
    const { changed } = migrateSettings({ settingsVersion: SETTINGS_VERSION });
    expect(changed).toBe(false);
  });

  it("treats a missing version as needing migration", () => {
    const { data, changed } = migrateSettings({});
    expect(changed).toBe(true);
    expect(data.settingsVersion).toBe(SETTINGS_VERSION);
  });

  it("does not mutate the input object", () => {
    const raw = { settingsVersion: 1, audioAutoBeats: true };
    migrateSettings(raw);
    expect(raw).toEqual({ settingsVersion: 1, audioAutoBeats: true });
  });
});
