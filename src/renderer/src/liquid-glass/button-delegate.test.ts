import { describe, expect, it } from "vitest";
import { pickDelegatedButton } from "./button-delegate";

function button(left: number, width = 36): HTMLElement {
  const el = document.createElement("button");
  el.getBoundingClientRect = () =>
    ({
      left,
      right: left + width,
      top: 7,
      bottom: 41,
      width,
      height: 34,
      x: left,
      y: 7,
      toJSON: () => ({}),
    }) as DOMRect;
  return el;
}

describe("pickDelegatedButton", () => {
  const buttons = [button(16), button(52), button(88)];

  it("maps each segment of the merged zoom capsule", () => {
    expect(pickDelegatedButton(buttons, 30, 24)).toBe(buttons[0]);
    expect(pickDelegatedButton(buttons, 70, 24)).toBe(buttons[1]);
    expect(pickDelegatedButton(buttons, 100, 24)).toBe(buttons[2]);
  });

  it("ignores padding/outside area and missing coordinates", () => {
    expect(pickDelegatedButton(buttons, 12, 24)).toBeNull();
    expect(pickDelegatedButton(buttons, 130, 24)).toBeNull();
    expect(pickDelegatedButton(buttons, undefined, 24)).toBeNull();
    expect(pickDelegatedButton(buttons, 30, 60)).toBeNull();
  });
});
