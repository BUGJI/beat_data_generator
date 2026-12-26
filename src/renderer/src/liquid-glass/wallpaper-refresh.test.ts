// @vitest-environment node
import { describe, expect, it, vi } from "vitest";
import { createWallpaperRefresher } from "./wallpaper-refresh";

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((res) => {
    resolve = res;
  });
  return { promise, resolve };
}

function target() {
  const loaded: string[] = [];
  return {
    loaded,
    loadWallpaper: vi.fn((src: string) => {
      loaded.push(src);
    }),
  };
}

describe("createWallpaperRefresher", () => {
  it("loads the fallback synchronously then applies the composite", async () => {
    const pending = deferred<string>();
    const onApplied = vi.fn();
    const refresher = createWallpaperRefresher({
      fallback: (w, h) => `fallback:${w}x${h}`,
      composited: () => pending.promise,
      onApplied,
    });
    const eng = target();
    const done = refresher.refresh([eng], 100, 50);
    expect(eng.loaded).toEqual(["fallback:100x50"]);
    expect(onApplied).not.toHaveBeenCalled();
    pending.resolve("composited");
    await done;
    expect(eng.loaded).toEqual(["fallback:100x50", "composited"]);
    expect(onApplied).toHaveBeenCalledTimes(1);
  });

  it("keeps the fallback when there is no composite (no image / decode failure)", async () => {
    const onApplied = vi.fn();
    const refresher = createWallpaperRefresher({
      fallback: () => "fallback",
      composited: async () => "fallback",
      onApplied,
    });
    const eng = target();
    await refresher.refresh([eng], 100, 100);
    expect(eng.loaded).toEqual(["fallback"]);
    expect(onApplied).not.toHaveBeenCalled();
  });

  it("ignores stale composites from earlier refreshes", async () => {
    const first = deferred<string>();
    const second = deferred<string>();
    let call = 0;
    const refresher = createWallpaperRefresher({
      fallback: (w, h) => `fallback:${w}x${h}`,
      composited: () => (++call === 1 ? first.promise : second.promise),
    });
    const eng = target();
    const firstDone = refresher.refresh([eng], 100, 100);
    const secondDone = refresher.refresh([eng], 120, 120);
    second.resolve("new-bg");
    await secondDone;
    first.resolve("old-bg");
    await firstDone;
    expect(eng.loaded).toEqual([
      "fallback:100x100",
      "fallback:120x120",
      "new-bg",
    ]);
  });

  it("ignores a composite when its target became invalid mid-flight", async () => {
    const pending = deferred<string>();
    const refresher = createWallpaperRefresher({
      fallback: () => "fallback",
      composited: () => pending.promise,
    });
    const eng = target();
    let current = true;
    const done = refresher.refresh([eng], 100, 100, () => current);
    current = false; // e.g. settings engine disposed or panel size changed
    pending.resolve("stale-bg");
    await done;
    expect(eng.loaded).toEqual(["fallback"]);
  });

  it("invalidates in-flight composites when the engine is disposed", async () => {
    const pending = deferred<string>();
    const refresher = createWallpaperRefresher({
      fallback: () => "fallback",
      composited: () => pending.promise,
    });
    const eng = target();
    const done = refresher.refresh([eng], 100, 100);
    refresher.invalidate();
    pending.resolve("late-bg");
    await done;
    expect(eng.loaded).toEqual(["fallback"]);
  });
});
