import { describe, expect, it } from "vitest";
import { isInteractivePointerTarget } from "./useTimelineGestures";

describe("isInteractivePointerTarget", () => {
  it("recognizes buttons and nested control content as interactive", () => {
    const button = document.createElement("button");
    const icon = document.createElementNS("http://www.w3.org/2000/svg", "svg");
    button.appendChild(icon);
    document.body.appendChild(button);
    expect(isInteractivePointerTarget(button)).toBe(true);
    expect(isInteractivePointerTarget(icon)).toBe(true);
    button.remove();
  });

  it("does not treat plain editor/canvas targets as controls", () => {
    const canvas = document.createElement("canvas");
    document.body.appendChild(canvas);
    expect(isInteractivePointerTarget(canvas)).toBe(false);
    expect(isInteractivePointerTarget(null)).toBe(false);
    canvas.remove();
  });
});
