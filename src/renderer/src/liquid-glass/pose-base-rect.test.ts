import { beforeAll, describe, expect, it } from "vitest";

interface RectBox {
  left: number;
  top: number;
  width: number;
  height: number;
}

interface Pose {
  tx: number;
  ty: number;
  rot: number;
  sx: number;
  sy: number;
}

type PoseBaseRect = (box: RectBox, pose: Pose | null) => RectBox;

let poseBaseRect: PoseBaseRect;

beforeAll(async () => {
  const w = window as unknown as {
    Physics?: unknown;
    GlassEngine?: unknown;
  };
  w.Physics = w.Physics ?? {};
  w.GlassEngine = {
    colorControls: () => new Float32Array(16),
    vibrancy: () => new Float32Array(16),
  };
  // @ts-expect-error plain IIFE script attaches window.Components at import time
  await import("./components.js");
  poseBaseRect = (
    window as unknown as {
      Components: { poseBaseRect: PoseBaseRect };
    }
  ).Components.poseBaseRect;
});

/** Forward CSS transform: translate(T) rotate(R) scale(S), origin center. */
function transformedBox(base: RectBox, pose: Pose): RectBox {
  const cx = base.left + base.width / 2 + pose.tx;
  const cy = base.top + base.height / 2 + pose.ty;
  const c = Math.abs(Math.cos(pose.rot));
  const s = Math.abs(Math.sin(pose.rot));
  const w =
    base.width * Math.abs(pose.sx) * c + base.height * Math.abs(pose.sy) * s;
  const h =
    base.width * Math.abs(pose.sx) * s + base.height * Math.abs(pose.sy) * c;
  return { left: cx - w / 2, top: cy - h / 2, width: w, height: h };
}

function expectClose(actual: RectBox, expected: RectBox): void {
  expect(actual.left).toBeCloseTo(expected.left, 4);
  expect(actual.top).toBeCloseTo(expected.top, 4);
  expect(actual.width).toBeCloseTo(expected.width, 4);
  expect(actual.height).toBeCloseTo(expected.height, 4);
}

describe("poseBaseRect", () => {
  const base: RectBox = { left: 10, top: 20, width: 100, height: 40 };

  it("returns the box unchanged without a pose", () => {
    expect(poseBaseRect(base, null)).toBe(base);
  });

  it("inverts translate + scale without rotation", () => {
    const pose: Pose = { tx: 2, ty: -3, rot: 0, sx: 1.2, sy: 0.8 };
    expectClose(poseBaseRect(transformedBox(base, pose), pose), base);
  });

  it("inverts the small rebound rotation used by GlisseMenu", () => {
    for (const rot of [0.026, -0.026, 0.01]) {
      const pose: Pose = { tx: 1.5, ty: -2.4, rot, sx: 0.945, sy: 0.945 };
      expectClose(poseBaseRect(transformedBox(base, pose), pose), base);
    }
  });
});
