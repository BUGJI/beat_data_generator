// @vitest-environment node
import { describe, it, expect } from "vitest";
import {
  BPM_MAX,
  BPM_MIN,
  buildTempoMap,
  clampBpm,
  msPerBeat,
  snapBeat,
  beatParts,
  fmtBarBeat,
} from "./tempo";
import type { BpmPoint } from "./types";
import { FREE_NUMBERS, STRICT_NUMBERS } from "@shared/limits";

const point = (
  beat: number,
  mode: BpmPoint["mode"],
  value: number,
): BpmPoint => ({ id: `p${beat}`, beat, mode, value });

describe("clampBpm", () => {
  it("keeps bpm strictly positive without an upper cap", () => {
    expect(clampBpm(0)).toBe(BPM_MIN);
    expect(clampBpm(-5)).toBe(BPM_MIN);
    expect(clampBpm(5000)).toBe(5000);
    expect(clampBpm(120)).toBe(120);
  });

  it("drops all bounds when free input is enabled", () => {
    expect(clampBpm(0, FREE_NUMBERS)).toBe(0);
    expect(clampBpm(-5, FREE_NUMBERS)).toBe(-5);
    expect(clampBpm(5000, FREE_NUMBERS)).toBe(5000);
  });

  it("repairs non-finite input in strict mode", () => {
    for (const bad of [Number.NaN, Infinity, -Infinity]) {
      expect(clampBpm(bad)).toBe(BPM_MIN);
      expect(Number.isFinite(clampBpm(bad))).toBe(true);
    }
  });
});

describe("snapBeat", () => {
  it("rounds to whole beats when div <= 1", () => {
    expect(snapBeat(1.4, 1)).toBe(1);
    expect(snapBeat(1.6, 1)).toBe(2);
    expect(snapBeat(2.5, 0)).toBe(3);
  });

  it("snaps to 1/div subdivisions", () => {
    expect(snapBeat(1.26, 4)).toBe(1.25);
    expect(snapBeat(1.13, 4)).toBe(1.25);
    expect(snapBeat(1.1, 4)).toBe(1);
    expect(snapBeat(2.015, 32)).toBeCloseTo(2, 10);
  });

  it("keeps values already on the grid", () => {
    expect(snapBeat(3.25, 4)).toBe(3.25);
    expect(snapBeat(8, 32)).toBe(8);
  });
});

describe("beatParts / fmtBarBeat", () => {
  it("splits beats into 4/4 bar and in-bar positions", () => {
    expect(beatParts(0)).toEqual({ bar: 1, inBar: 0 });
    expect(beatParts(4)).toEqual({ bar: 2, inBar: 0 });
    expect(beatParts(17.25)).toEqual({ bar: 5, inBar: 1.25 });
    expect(beatParts(-3)).toEqual({ bar: 1, inBar: 0 });
    expect(beatParts(4, 3)).toEqual({ bar: 2, inBar: 1 });
    expect(beatParts(6, 3)).toEqual({ bar: 3, inBar: 0 });
  });

  it("formats bar and beat", () => {
    expect(fmtBarBeat(17.25)).toBe("5·1.25");
    expect(fmtBarBeat(5)).toBe("2·1");
  });
});

describe("buildTempoMap", () => {
  it("maps beats and time for a constant tempo", () => {
    const map = buildTempoMap(120, 0, []);
    expect(map.timeOfBeat(0)).toBe(0);
    expect(map.timeOfBeat(1)).toBe(500);
    expect(map.timeOfBeat(4)).toBe(2000);
    expect(map.beatOfTime(1000)).toBe(2);
    expect(map.bpmAtBeat(10)).toBe(120);
    expect(map.bpmAtTime(1000)).toBe(120);
    expect(map.segments).toHaveLength(1);
  });

  it("applies the offset", () => {
    const map = buildTempoMap(120, 250, []);
    expect(map.timeOfBeat(0)).toBe(250);
    expect(map.timeOfBeat(1)).toBe(750);
    expect(map.beatOfTime(250)).toBe(0);
    expect(map.beatOfTime(750)).toBe(1);
  });

  it("handles absolute tempo changes", () => {
    const map = buildTempoMap(120, 0, [point(4, "abs", 60)]);
    expect(map.bpmAtBeat(3.99)).toBe(120);
    expect(map.bpmAtBeat(4)).toBe(60);
    expect(map.timeOfBeat(4)).toBe(2000);
    expect(map.timeOfBeat(8)).toBe(6000);
    expect(map.segments).toHaveLength(2);
    expect(map.segments[0].timeEndMs).toBe(2000);
  });

  it("handles multiplier tempo changes", () => {
    const map = buildTempoMap(120, 0, [point(4, "mult", 2)]);
    expect(map.bpmAtBeat(4)).toBe(240);
    // 4 beats @120 (2000ms) + 4 beats @240 (1000ms)
    expect(map.timeOfBeat(8)).toBe(3000);
  });

  it("keeps the base bpm and point values positive", () => {
    const map = buildTempoMap(5000, 0, [point(2, "abs", 1)]);
    expect(map.bpmAtBeat(0)).toBe(5000);
    expect(map.bpmAtBeat(2)).toBe(1);
  });

  it("sorts points and ignores non-positive beats", () => {
    const map = buildTempoMap(120, 0, [
      point(8, "abs", 60),
      point(4, "abs", 240),
      point(0, "abs", 30),
    ]);
    expect(map.bpmAtBeat(4)).toBe(240);
    expect(map.bpmAtBeat(8)).toBe(60);
    expect(map.segments).toHaveLength(3);
  });

  it("round-trips beat <-> time across segments", () => {
    const map = buildTempoMap(100, 137, [
      point(3, "abs", 150),
      point(5.5, "mult", 0.5),
    ]);
    for (const b of [0, 1, 3, 4.25, 5.5, 9, 17.125]) {
      expect(map.beatOfTime(map.timeOfBeat(b))).toBeCloseTo(b, 6);
      expect(map.bpmAtTime(map.timeOfBeat(b))).toBeCloseTo(map.bpmAtBeat(b), 6);
    }
  });

  it("keeps conversions continuous at tempo-change boundaries and offsets", () => {
    const offset = 250;
    const map = buildTempoMap(120, offset, [
      point(4, "abs", 60),
      point(8, "mult", 2),
    ]);
    // 4 beats @120 = 2000ms after the offset; 4 beats @60 = 4000ms after that.
    expect(map.timeOfBeat(4)).toBe(offset + 2000);
    expect(map.timeOfBeat(8)).toBe(offset + 6000);
    expect(map.beatOfTime(offset + 2000)).toBe(4);
    expect(map.beatOfTime(offset + 6000)).toBe(8);
    expect(map.bpmAtBeat(4 - 1e-9)).toBe(120);
    expect(map.bpmAtBeat(4)).toBe(60);
    expect(map.bpmAtBeat(8)).toBe(120);
    expect(map.beatOfTime(offset + 2000 - 1e-6)).toBeLessThan(4);
    expect(map.beatOfTime(offset + 2000 + 1e-6)).toBeGreaterThan(4);
    expect(map.timeOfBeat(0)).toBe(offset);
    expect(map.beatOfTime(offset)).toBe(0);
  });

  it("keeps beat/time intervals usable for invalid or extreme BPM inputs", () => {
    const badValues = [0, -1, Number.NaN, Infinity, -Infinity, 1e308, 1e-9];
    for (const policy of [STRICT_NUMBERS, FREE_NUMBERS]) {
      for (const bad of badValues) {
        const map = buildTempoMap(
          bad,
          100,
          [point(1, "abs", bad), point(2, "mult", bad), point(3, "abs", 120)],
          policy,
        );
        for (const seg of map.segments) {
          expect(Number.isFinite(seg.bpm)).toBe(true);
          expect(seg.bpm).toBeGreaterThan(0);
          expect(seg.bpm).toBeLessThanOrEqual(BPM_MAX);
        }
        const t1 = map.timeOfBeat(1);
        const t2 = map.timeOfBeat(2);
        expect(Number.isFinite(t1)).toBe(true);
        expect(Number.isFinite(t2)).toBe(true);
        expect(t2).toBeGreaterThan(t1);
        for (const b of [0, 1, 2, 3, 4]) {
          const t = map.timeOfBeat(b);
          expect(Number.isFinite(t)).toBe(true);
          expect(map.beatOfTime(t)).toBeCloseTo(b, 9);
        }
      }
    }
  });

  it("keeps msPerBeat finite and positive for unusable BPMs", () => {
    for (const bad of [0, -1, Number.NaN, Infinity, -Infinity, 1e308]) {
      const ms = msPerBeat(bad);
      expect(Number.isFinite(ms)).toBe(true);
      expect(ms).toBeGreaterThan(0);
    }
  });
});

/** Deterministic PRNG so generated tempo-map cases are reproducible. */
function lcg(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    return s / 0x1_0000_0000;
  };
}

describe("buildTempoMap / generated properties", () => {
  // Round-trip tolerance is relative to beat magnitude; at the generated
  // ranges this is well above float noise (~1e-12 beats) yet catches drift.
  const ROUND_TRIP_TOLERANCE = 1e-9;

  it("round-trips and stays monotonic across generated tempo segments", () => {
    const rand = lcg(0xbd6);
    for (let caseIndex = 0; caseIndex < 60; caseIndex++) {
      const baseBpm = 0.5 + rand() * 320;
      const offsetMs = Math.floor(rand() * 5000);
      const count = Math.floor(rand() * 6);
      const points: BpmPoint[] = [];
      let beat = 0.5 + rand() * 2;
      for (let i = 0; i < count; i++) {
        const abs = rand() < 0.5;
        points.push({
          id: `p${caseIndex}-${i}`,
          beat,
          mode: abs ? "abs" : "mult",
          value: abs ? 20 + rand() * 400 : 0.25 + rand() * 3.5,
        });
        beat += 0.5 + rand() * 8;
      }
      const map = buildTempoMap(baseBpm, offsetMs, points);

      for (const seg of map.segments) {
        expect(Number.isFinite(seg.bpm)).toBe(true);
        expect(seg.bpm).toBeGreaterThan(0);
        expect(seg.bpm).toBeLessThanOrEqual(BPM_MAX);
      }

      let prevBeat = 0;
      let prevTime = map.timeOfBeat(0);
      for (let k = 0; k < 12; k++) {
        const b = prevBeat + 0.125 + rand() * 6;
        const t = map.timeOfBeat(b);
        expect(Number.isFinite(t)).toBe(true);
        expect(t).toBeGreaterThan(prevTime);
        const back = map.beatOfTime(t);
        expect(
          Math.abs(back - b),
          `case ${caseIndex}: beat ${b} -> ${t} -> ${back}`,
        ).toBeLessThanOrEqual(ROUND_TRIP_TOLERANCE * Math.max(1, b));
        expect(map.bpmAtTime(t)).toBeCloseTo(map.bpmAtBeat(b), 6);
        prevBeat = b;
        prevTime = t;
      }
    }
  });
});
