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

  it("follows small drags but stays bounded for huge raw movement", () => {
    const small = parse(menuButtonDeformTransform(75, 34, 1, 30, 0));
    expect(small.dx).toBeGreaterThan(1);
    expect(small.dx).toBeLessThan(2);
    const huge = parse(menuButtonDeformTransform(75, 34, 1, 500, 500));
    expect(Math.abs(huge.dx)).toBeLessThan(34);
    expect(Math.abs(huge.dy)).toBeLessThan(34);
  });

  it("returns to identity when released", () => {
    const t = parse(menuButtonDeformTransform(75, 34, 0, 0, 0));
    expect(t.sx).toBe(1);
    expect(t.sy).toBe(1);
    expect(t.dx).toBe(0);
    expect(t.dy).toBe(0);
  });
});
