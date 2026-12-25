import { beforeAll, describe, expect, it } from "vitest";

interface SpringLike {
  value: number;
  isAnimating: boolean;
  update(now: number): number;
  animateTo(target: number, config: unknown, vel?: number, now?: number): void;
}

interface DragLike {
  pressProgress: number;
  scaleX: number;
  scaleY: number;
  update(now: number): void;
  onDragStart(pos: [number, number], now: number): void;
}

interface PhysicsApi {
  springConfig(damping: number, stiffness: number, threshold?: number): unknown;
  SpringValue: new (initial: number, config: unknown) => SpringLike;
  DampedDragAnimation: new (opts: Record<string, unknown>) => DragLike;
}

function physics(): PhysicsApi {
  return (window as unknown as { Physics: PhysicsApi }).Physics;
}

beforeAll(async () => {
  // @ts-expect-error plain IIFE script attaches window.Physics at import time
  await import("./physics.js");
});

describe("idle wake spring stability", () => {
  it("advances only one frame after a long idle gap", () => {
    const P = physics();
    const cfg = P.springConfig(0.5, 300, 0.001);
    const s = new P.SpringValue(0, cfg);
    s.update(1000); // initialise timestamp
    s.update(1016);
    // LGL slept for 14s; pressing the control wakes it at t=15000.
    s.animateTo(1, cfg, undefined, 15000);
    const first = s.update(15016);
    expect(first).toBeGreaterThan(0);
    // At one 30fps step the press spring is ~0.13; the old 250ms cap jumped >1.
    expect(first).toBeLessThan(0.35);
    const next = s.update(15032);
    expect(next).toBeGreaterThan(first);
  });

  it("keeps slider press/scale deformation smooth right after idle", () => {
    const P = physics();
    const drag = new P.DampedDragAnimation({
      initialValue: 0,
      valueRange: [0, 100],
      visibilityThreshold: 1,
      initialScale: 1,
      pressedScale: 1.5,
    });
    drag.update(1000);
    drag.update(1016);
    drag.onDragStart([0, 0], 15000);
    drag.update(15016);
    expect(drag.scaleX).toBeGreaterThan(1);
    // Old 250ms step overshot to ~1.54 in the very first frame.
    expect(drag.scaleX).toBeLessThan(1.25);
    expect(drag.scaleY).toBeLessThan(1.25);
  });
});
