import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  flushPluginStorage,
  loadPluginStorage,
  pluginStorageFor,
} from "./storage";

const getPluginData =
  vi.fn<() => Promise<Record<string, Record<string, unknown>>>>();
const setPluginData =
  vi.fn<(id: string, data: Record<string, unknown>) => Promise<boolean>>();

beforeEach(async () => {
  vi.useFakeTimers();
  getPluginData.mockResolvedValue({
    "plugin.a": { existing: 1, keep: "yes" },
    "plugin.b": { other: true },
  });
  setPluginData.mockResolvedValue(true);
  window.api = {
    getPluginData,
    setPluginData,
  } as unknown as typeof window.api;
  await loadPluginStorage();
});

afterEach(() => {
  // Let any already-scheduled debounce timer fire so module-level flushTimer
  // is reset before the next test enables fake timers again.
  vi.runOnlyPendingTimers();
  vi.useRealTimers();
  getPluginData.mockReset();
  setPluginData.mockReset();
});

describe("plugin storage", () => {
  it("isolates namespaces and returns defaults for missing keys", () => {
    const a = pluginStorageFor("plugin.a");
    const b = pluginStorageFor("plugin.b");
    expect(a.get("existing")).toBe(1);
    expect(a.get("missing", "fallback")).toBe("fallback");
    expect(b.get("other")).toBe(true);
    expect(b.all()).toEqual({ other: true });

    a.set("onlyA", { nested: [1, 2] });
    expect(b.get("onlyA", null)).toBeNull();
    flushPluginStorage("plugin.a");
  });

  it("coalesces pending writes and flushes the full bag on unload", () => {
    const a = pluginStorageFor("plugin.a");
    a.set("one", 1);
    a.set("two", 2);
    a.remove("two");
    expect(setPluginData).not.toHaveBeenCalled();

    flushPluginStorage("plugin.a");

    expect(setPluginData).toHaveBeenCalledTimes(1);
    expect(setPluginData).toHaveBeenCalledWith("plugin.a", {
      existing: 1,
      keep: "yes",
      one: 1,
    });
  });

  it("writes pending edits automatically after the debounce window", () => {
    const b = pluginStorageFor("plugin.b");
    b.set("changed", 42);
    vi.advanceTimersByTime(149);
    expect(setPluginData).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1);
    expect(setPluginData).toHaveBeenCalledWith("plugin.b", {
      other: true,
      changed: 42,
    });
  });

  it("clears only the plugin's own bag and persists the empty bag", () => {
    const a = pluginStorageFor("plugin.a");
    a.clear();
    flushPluginStorage("plugin.a");
    expect(setPluginData).toHaveBeenCalledWith("plugin.a", {});
    expect(pluginStorageFor("plugin.b").all()).toEqual({ other: true });
  });
});
