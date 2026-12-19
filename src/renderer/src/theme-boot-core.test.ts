import { describe, expect, it } from "vitest";
import {
  detectBootLocale,
  experimentalStrings,
  parseRestoreFlag,
  RESTORE_FLAG_MAX_AGE_MS,
} from "./theme-boot-core";

describe("detectBootLocale", () => {
  it("prefers a persisted supported locale", () => {
    expect(detectBootLocale("ko", "zh-CN")).toBe("ko");
    expect(detectBootLocale("zh", "en-US")).toBe("zh");
    expect(detectBootLocale("en", "ko-KR")).toBe("en");
  });

  it("falls back to the navigator language, then en", () => {
    expect(detectBootLocale(null, "zh-TW")).toBe("zh");
    expect(detectBootLocale(null, "ko-KR")).toBe("ko");
    expect(detectBootLocale("fr", "de-DE")).toBe("en");
    expect(detectBootLocale(null, "")).toBe("en");
  });
});

describe("experimentalStrings", () => {
  it("provides translated labels for every locale", () => {
    expect(experimentalStrings("zh").label).toBe("液态玻璃");
    expect(experimentalStrings("en").label).toBe("Liquid Glass");
    expect(experimentalStrings("ko").label).toBe("리퀴드 글라스");
    expect(experimentalStrings("en").saveFailed).not.toBe(
      experimentalStrings("zh").saveFailed,
    );
    expect(experimentalStrings("en").webglUnavailable).toContain("WebGL2");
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
