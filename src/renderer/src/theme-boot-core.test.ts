// @vitest-environment node
import { describe, expect, it } from "vitest";
import {
  buildRestoreFlag,
  parseRestoreFlag,
  projectCountsMatch,
  readStoredThemeMode,
  RESTORE_FLAG_MAX_AGE_MS,
  resolveBootMode,
  resolveUsableThemeMode,
  THEME_MODE_KEY,
  writeStoredThemeMode,
} from "./theme-boot-core";

describe("storage-backed theme mode", () => {
  it("defaults to classic and recognises glass", () => {
    expect(readStoredThemeMode({ getItem: () => null })).toBe("classic");
    expect(readStoredThemeMode({ getItem: () => "glass" })).toBe("glass");
    expect(readStoredThemeMode({ getItem: () => "classic" })).toBe("classic");
    expect(
      readStoredThemeMode({
        getItem: (k) => (k === THEME_MODE_KEY ? "glass" : null),
      }),
    ).toBe("glass");
  });

  it("survives throwing or unavailable storage", () => {
    expect(
      readStoredThemeMode({
        getItem: () => {
          throw new Error("denied");
        },
      }),
    ).toBe("classic");
    expect(
      writeStoredThemeMode("classic", {
        setItem: () => {
          throw new Error("denied");
        },
      }),
    ).toBeUndefined();
  });

  it("writes the selected mode under the shared key", () => {
    const calls: Array<[string, string]> = [];
    writeStoredThemeMode("classic", {
      setItem: (key, value) => calls.push([key, value]),
    });
    expect(calls).toEqual([[THEME_MODE_KEY, "classic"]]);
  });
});

describe("resolveBootMode", () => {
  it("keeps classic regardless of WebGL availability", () => {
    expect(resolveBootMode("classic", { dev: false, webgl2: false })).toBe(
      "classic",
    );
    expect(resolveBootMode("classic", { dev: true, webgl2: true })).toBe(
      "classic",
    );
  });

  it("falls back to classic in production without WebGL2", () => {
    expect(resolveBootMode("glass", { dev: false, webgl2: false })).toBe(
      "classic",
    );
    expect(resolveBootMode("glass", { dev: false, webgl2: true })).toBe(
      "glass",
    );
  });

  it("keeps serving glass in dev without WebGL2", () => {
    expect(resolveBootMode("glass", { dev: true, webgl2: false })).toBe(
      "glass",
    );
  });

  it("resolves auxiliary pages without a glass fallback bundle", () => {
    expect(resolveUsableThemeMode("glass", false)).toBe("classic");
    expect(resolveUsableThemeMode("glass", true)).toBe("glass");
    expect(resolveUsableThemeMode("classic", true)).toBe("classic");
  });
});

describe("restore helpers", () => {
  const now = 1_700_000_000_000;
  const project = {
    projectPath: "/tmp/a.bdg",
    dirty: true,
    name: "demo",
    bpmPoints: [1, 2, 3],
    markers: [1, 2],
    notes: [1],
    tracks: [1, 2, 3, 4],
  };

  it("builds a normalized restore flag from project state", () => {
    expect(buildRestoreFlag(project, now)).toEqual({
      createdAt: now,
      projectPath: "/tmp/a.bdg",
      dirty: true,
      name: "demo",
      bpm: 3,
      markers: 2,
      notes: 1,
      tracks: 4,
    });
    expect(
      buildRestoreFlag(
        { projectPath: "", dirty: false, name: null, markers: undefined },
        now,
      ),
    ).toEqual({
      createdAt: now,
      projectPath: null,
      dirty: false,
      name: "",
      bpm: 0,
      markers: 0,
      notes: 0,
      tracks: 0,
    });
  });

  it("checks restored project counts against the flag", () => {
    const flag = buildRestoreFlag(project, now);
    expect(projectCountsMatch(flag, project)).toBe(true);
    expect(projectCountsMatch(flag, { ...project, markers: [1] })).toBe(false);
    expect(projectCountsMatch(flag, null)).toBe(false);
  });
});

describe("parseRestoreFlag", () => {
  const now = 1_700_000_000_000;
  const valid = {
    createdAt: now - 1000,
    projectPath: "/tmp/a.json",
    dirty: true,
    name: "demo",
    bpm: 3,
    markers: 2,
    notes: 1,
    tracks: 4,
  };

  it("accepts a fresh flag and normalizes fields", () => {
    const flag = parseRestoreFlag(
      JSON.stringify({ ...valid, markers: -2, extra: "ignored" }),
      now,
    );
    expect(flag).toEqual({
      createdAt: valid.createdAt,
      projectPath: "/tmp/a.json",
      dirty: true,
      name: "demo",
      bpm: 3,
      markers: 0,
      notes: 1,
      tracks: 4,
    });
  });

  it("rejects stale flags, including flags without createdAt", () => {
    expect(
      parseRestoreFlag(
        JSON.stringify({
          ...valid,
          createdAt: now - RESTORE_FLAG_MAX_AGE_MS - 1,
        }),
        now,
      ),
    ).toBeNull();
    const { createdAt: _createdAt, ...legacy } = valid;
    expect(parseRestoreFlag(JSON.stringify(legacy), now)).toBeNull();
  });

  it("rejects malformed JSON and invalid bool/string fields", () => {
    expect(parseRestoreFlag("not-json", now)).toBeNull();
    expect(parseRestoreFlag("null", now)).toBeNull();
    expect(
      parseRestoreFlag(
        JSON.stringify({ createdAt: now, dirty: "yes", projectPath: 42 }),
        now,
      ),
    ).toEqual({
      createdAt: now,
      projectPath: null,
      dirty: false,
      name: "",
      bpm: 0,
      markers: 0,
      notes: 0,
      tracks: 0,
    });
  });
});
