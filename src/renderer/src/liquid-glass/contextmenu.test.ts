import { afterEach, describe, expect, it } from "vitest";
import { forwardContextMenu } from "./contextmenu";

afterEach(() => {
  document.body.innerHTML = "";
});

function makeSourceAndNative(): {
  source: HTMLDivElement;
  wrapper: HTMLSpanElement;
  native: HTMLButtonElement;
} {
  const source = document.createElement("div");
  const wrapper = document.createElement("span");
  const native = document.createElement("button");
  wrapper.appendChild(native);
  document.body.append(source, wrapper);
  return { source, wrapper, native };
}

describe("forwardContextMenu", () => {
  it("re-dispatches the event on the native button with coordinates and modifiers", () => {
    const { source, wrapper, native } = makeSourceAndNative();
    const events: MouseEvent[] = [];
    wrapper.addEventListener("contextmenu", (e) => {
      events.push(e as MouseEvent);
      e.preventDefault();
    });
    forwardContextMenu(source, native);

    const original = new MouseEvent("contextmenu", {
      bubbles: true,
      cancelable: true,
      clientX: 42,
      clientY: 17,
      screenX: 420,
      screenY: 170,
      ctrlKey: true,
      shiftKey: true,
      altKey: true,
      metaKey: true,
    });
    source.dispatchEvent(original);

    expect(events).toHaveLength(1);
    const seen = events[0];
    expect(seen.target).toBe(native);
    expect(seen.clientX).toBe(42);
    expect(seen.clientY).toBe(17);
    expect(seen.screenX).toBe(420);
    expect(seen.screenY).toBe(170);
    expect(seen.ctrlKey).toBe(true);
    expect(seen.shiftKey).toBe(true);
    expect(seen.altKey).toBe(true);
    expect(seen.metaKey).toBe(true);
    expect(original.defaultPrevented).toBe(true);
  });

  it("leaves the clone event alone when the native handler does not prevent it", () => {
    const { source, wrapper, native } = makeSourceAndNative();
    let seen = false;
    wrapper.addEventListener("contextmenu", () => {
      seen = true;
    });
    forwardContextMenu(source, native);

    const original = new MouseEvent("contextmenu", {
      bubbles: true,
      cancelable: true,
    });
    source.dispatchEvent(original);

    expect(seen).toBe(true);
    expect(original.defaultPrevented).toBe(false);
  });
});
