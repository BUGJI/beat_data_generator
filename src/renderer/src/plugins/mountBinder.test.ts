import { createApp, h, nextTick, reactive } from "vue";
import { describe, expect, it, vi } from "vitest";
import { createMountBinder } from "./mountBinder";

function hostEl(): HTMLElement {
  return document.createElement("div");
}

describe("createMountBinder", () => {
  it("mounts once per element even when the ref fires repeatedly", () => {
    const mount = vi.fn(() => vi.fn());
    const binder = createMountBinder(() => mount);
    const el = hostEl();

    binder.bind("a", el);
    binder.bind("a", el);
    binder.bind("a", el);

    expect(mount).toHaveBeenCalledTimes(1);
    expect(mount).toHaveBeenCalledWith(el);
  });

  it("runs the cleanup once on unmount and mounts again on reopen", () => {
    const cleanup = vi.fn();
    const mount = vi.fn(() => cleanup);
    const binder = createMountBinder(() => mount);

    binder.bind("a", hostEl());
    binder.bind("a", null);
    binder.bind("a", null);

    expect(cleanup).toHaveBeenCalledTimes(1);

    binder.bind("a", hostEl());
    expect(mount).toHaveBeenCalledTimes(2);
  });

  it("cleans up the previous element when the host element is replaced", () => {
    const firstCleanup = vi.fn();
    const mount = vi
      .fn()
      .mockReturnValueOnce(firstCleanup)
      .mockReturnValueOnce(vi.fn());
    const binder = createMountBinder(() => mount);

    binder.bind("a", hostEl());
    binder.bind("a", hostEl());

    expect(firstCleanup).toHaveBeenCalledTimes(1);
    expect(mount).toHaveBeenCalledTimes(2);
  });

  it("ignores keys whose mount function disappeared", () => {
    const binder = createMountBinder(() => null);

    expect(() => binder.bind("gone", hostEl())).not.toThrow();
  });

  it("does not retry a mount that threw", () => {
    const spy = vi.spyOn(console, "error").mockImplementation(() => {});
    const mount = vi.fn(() => {
      throw new Error("boom");
    });
    const binder = createMountBinder(() => mount);
    const el = hostEl();

    binder.bind("a", el);
    binder.bind("a", el);

    expect(mount).toHaveBeenCalledTimes(1);
    spy.mockRestore();
  });

  it("disposes every mounted key", () => {
    const first = vi.fn();
    const second = vi.fn();
    const mount = vi
      .fn()
      .mockReturnValueOnce(first)
      .mockReturnValueOnce(second);
    const binder = createMountBinder(() => mount);

    binder.bind("a", hostEl());
    binder.bind("b", hostEl());

    binder.dispose();

    expect(first).toHaveBeenCalledTimes(1);
    expect(second).toHaveBeenCalledTimes(1);
  });

  it("keeps the mount through Vue re-renders driven by reactive state", async () => {
    const container = document.createElement("div");
    document.body.appendChild(container);
    const cleanup = vi.fn();
    const mount = vi.fn(() => cleanup);
    const binder = createMountBinder(() => mount);
    const refCb = (el: unknown): void =>
      binder.bind("a", el as HTMLElement | null);
    const state = reactive({ x: 0 });
    const app = createApp({
      render: () => h("div", { ref: refCb, style: { left: `${state.x}px` } }),
    });

    app.mount(container);
    expect(mount).toHaveBeenCalledTimes(1);

    state.x = 10;
    await nextTick();
    state.x = 20;
    await nextTick();

    expect(mount).toHaveBeenCalledTimes(1);

    app.unmount();
    expect(cleanup).toHaveBeenCalledTimes(1);
    container.remove();
  });
});
