import type { BpmPoint, Segment } from "./types";
import { STRICT_NUMBERS, type NumberPolicy } from "@shared/limits";

/** Smallest usable BPM at the UI's 1-decimal precision and time-engine floor. */
export const BPM_MIN = 0.1;

/**
 * Upper bound enforced at the time-engine boundary. It is deliberately far
 * above musical tempos: the point is to keep `msPerBeat()` intervals positive
 * and representable even when free input is enabled or a hostile/corrupt file
 * supplies an extreme BPM. UI input policy remains separate (`clampBpm`).
 */
export const BPM_MAX = 1_000_000;

export interface TempoMap {
  segments: Segment[];
  bpmAtBeat: (beat: number) => number;
  bpmAtTime: (timeMs: number) => number;
  timeOfBeat: (beat: number) => number;
  beatOfTime: (timeMs: number) => number;
}

export function clampBpm(
  v: number,
  policy: NumberPolicy = STRICT_NUMBERS,
): number {
  if (policy.free) return v;
  // Strict mode still has to reject non-finite input: Math.max(BPM_MIN, NaN)
  // is NaN and Math.max(BPM_MIN, Infinity) is Infinity, either of which would
  // turn every time interval into NaN/0 downstream.
  if (!Number.isFinite(v) || v <= 0) return BPM_MIN;
  return Math.max(BPM_MIN, v);
}

/**
 * Time-engine invariant: effective BPMs are finite and within
 * [BPM_MIN, BPM_MAX]. Invalid values fall back to the previous/usable tempo
 * instead of silently producing negative, zero-width or infinite intervals.
 */
function engineBpm(v: number, fallback: number): number {
  if (!Number.isFinite(v) || v <= 0) return fallback;
  return Math.min(BPM_MAX, Math.max(BPM_MIN, v));
}

/** Milliseconds per beat at a given BPM (the one place this conversion lives). */
export function msPerBeat(bpm: number): number {
  return 60_000 / engineBpm(bpm, BPM_MIN);
}

/** Build ordered tempo segments from the base BPM (beat 0) and tempo-change points. */
export function buildTempoMap(
  baseBpm: number,
  offsetMs: number,
  points: BpmPoint[],
  policy: NumberPolicy = STRICT_NUMBERS,
): TempoMap {
  const sorted = [...points]
    .filter((p) => Number.isFinite(p.beat) && p.beat > 0)
    .sort((a, b) => a.beat - b.beat);

  const seg: Segment[] = [];
  let curBpm = engineBpm(clampBpm(baseBpm, policy), BPM_MIN);
  let curBeat = 0;
  let curTime = offsetMs;
  for (const p of sorted) {
    if (p.beat <= curBeat) continue;
    seg.push({
      beatStart: curBeat,
      beatEnd: p.beat,
      bpm: curBpm,
      timeStartMs: curTime,
      timeEndMs: null,
    });
    const durBeats = p.beat - curBeat;
    curTime += (durBeats * 60_000) / curBpm;
    const requested =
      p.mode === "abs"
        ? clampBpm(p.value, policy)
        : clampBpm(curBpm * p.value, policy);
    // An invalid multiplier keeps the previous effective tempo rather than
    // poisoning every following segment.
    curBpm = engineBpm(requested, p.mode === "abs" ? BPM_MIN : curBpm);
    curBeat = p.beat;
  }
  seg.push({
    beatStart: curBeat,
    beatEnd: null,
    bpm: curBpm,
    timeStartMs: curTime,
    timeEndMs: null,
  });

  seg.forEach((s, i) => {
    if (i + 1 < seg.length) s.timeEndMs = seg[i + 1].timeStartMs;
  });

  function timeOfBeat(beat: number): number {
    if (seg.length === 0) return offsetMs;
    if (beat <= seg[0].beatStart) {
      const s = seg[0];
      return s.timeStartMs + (beat - s.beatStart) * msPerBeat(s.bpm);
    }
    for (let i = 0; i < seg.length; i++) {
      const s = seg[i];
      if (s.beatEnd === null || beat < s.beatEnd) {
        return s.timeStartMs + (beat - s.beatStart) * msPerBeat(s.bpm);
      }
    }
    const last = seg[seg.length - 1];
    return last.timeStartMs + (beat - last.beatStart) * msPerBeat(last.bpm);
  }

  function beatOfTime(timeMs: number): number {
    if (seg.length === 0) return 0;
    if (timeMs <= seg[0].timeStartMs) {
      const s = seg[0];
      return s.beatStart + (timeMs - s.timeStartMs) / msPerBeat(s.bpm);
    }
    for (let i = 0; i < seg.length; i++) {
      const s = seg[i];
      if (s.timeEndMs === null || timeMs < s.timeEndMs) {
        return s.beatStart + (timeMs - s.timeStartMs) / msPerBeat(s.bpm);
      }
    }
    const last = seg[seg.length - 1];
    return last.beatStart + (timeMs - last.timeStartMs) / msPerBeat(last.bpm);
  }

  function bpmAtBeat(beat: number): number {
    if (seg.length === 0) return clampBpm(baseBpm, policy);
    if (beat <= seg[0].beatStart) return seg[0].bpm;
    for (let i = 0; i < seg.length; i++) {
      const s = seg[i];
      if (s.beatEnd === null || beat < s.beatEnd) return s.bpm;
    }
    return seg[seg.length - 1].bpm;
  }

  function bpmAtTime(timeMs: number): number {
    return bpmAtBeat(beatOfTime(timeMs));
  }

  return { segments: seg, bpmAtBeat, bpmAtTime, timeOfBeat, beatOfTime };
}

export function snapBeat(beat: number, div: number): number {
  if (div <= 1) return Math.round(beat);
  const step = 1 / div;
  return Math.round(beat / step) * step;
}

export function makeId(): string {
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
}

/** Bar/beat display, e.g. beat 17.25 at 4/4 -> bar 5, beat 1.25 */
export function beatParts(
  beat: number,
  beatsPerBar = 4,
): { bar: number; inBar: number } {
  const b = Math.max(0, beat);
  const perBar = Math.max(1, Math.round(beatsPerBar));
  const barIndex = Math.floor(b / perBar);
  return { bar: barIndex + 1, inBar: b - barIndex * perBar };
}

export function fmtBarBeat(beat: number, beatsPerBar = 4): string {
  const { bar, inBar } = beatParts(beat, beatsPerBar);
  return `${bar}·${inBar.toFixed(2).replace(/\.?0+$/, "")}`;
}
