import { describe, expect, it } from "vitest";
import { menuButtonDeformTransform } from "./menu-button-deform";

function parse(transform: string): {
  dx: number;
  dy: number;
  sx: number;
  sy: number;
} {
  const m =
    /translate\(([-\d.]+)px, ([-\d.]+)px\) scale\(([-\d.]+), ([-\d.]+)\)/.exec(
      transform,
    );
  if (!m) throw new Error("unexpected transform: " + transform);
  return { dx: +m[1]!, dy: +m[2]!, sx: +m[3]!, sy: +m[4]! };
}

describe("menuButtonDeformTransform", () => {
  it("grows on press with the LiquidButton 4dp/height formula", () => {
    const t = parse(menuButtonDeformTransform(75, 34, 1, 0, 0));
    expect(t.sx).toBeCloseTo(1 + 4 / 34, 3);
    expect(t.sy).toBeCloseTo(1 + 4 / 34, 3);
  });

  it("follows drags with bounded translation and raw-offset stretch", () => {
    const base = parse(menuButtonDeformTransform(75, 34, 1, 0, 0));
    const small = parse(menuButtonDeformTransform(75, 34, 1, 30, 0));
    expect(small.dx).toBeGreaterThan(1);
    expect(small.dx).toBeLessThan(2);
    // Horizontal pull stretches X more than Y, like LiquidButton.
    expect(small.sx).toBeGreaterThan(small.sy);
    expect(small.sx).toBeGreaterThan(base.sx + 0.03);
    const huge = parse(menuButtonDeformTransform(75, 34, 1, 500, 500));
    expect(Math.abs(huge.dx)).toBeLessThan(34);
    expect(Math.abs(huge.dy)).toBeLessThan(34);
    expect(huge.sx).toBeGreaterThan(small.sx);
  });

  it("returns to identity when released", () => {
    const t = parse(menuButtonDeformTransform(75, 34, 0, 0, 0));
    expect(t.sx).toBe(1);
    expect(t.sy).toBe(1);
    expect(t.dx).toBe(0);
    expect(t.dy).toBe(0);
  });
});
