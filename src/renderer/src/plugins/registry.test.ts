import { beforeEach, describe, expect, it } from "vitest";
import {
  actions,
  barButtons,
  closeAllPluginPanels,
  dropPluginTrackTypes,
  exporters,
  hasTypedef,
  importers,
  openPanels,
  panels,
  registerTrackType,
  shortcuts,
  timelineOverlays,
  trackTypes,
  uiHandleFor,
} from "./registry";

beforeEach(() => {
  actions.splice(0);
  panels.splice(0);
  shortcuts.splice(0);
  importers.splice(0);
  exporters.splice(0);
  timelineOverlays.splice(0);
  barButtons.splice(0);
  openPanels.splice(0);
  trackTypes.splice(0);
});

describe("plugin UI contributions lifecycle", () => {
  it("removes every contribution and closes open panels on dispose", () => {
    const ui = uiHandleFor("test.plugin");
    ui.registerAction({ label: "Run", run: () => {} });
    const panel = ui.registerPanel({
      id: "main",
      title: "Panel",
      mount: () => {},
    });
    ui.registerShortcut({
      id: "s",
      label: "S",
      combo: "Ctrl+1",
      run: () => {},
    });
    ui.registerImporter({ label: "Import", run: () => {} });
    ui.registerExporter({ label: "Export", run: () => {} });
    ui.registerTimelineOverlay({ id: "o", mount: () => {} });
    const button = ui.registerBarButton({
      id: "b",
      title: "B",
      toggle: true,
      run: () => {},
    });

    panel.open();
    button.setActive(true);
    expect(openPanels).toHaveLength(1);
    expect(button.isActive()).toBe(true);

    ui.dispose();

    expect(actions).toHaveLength(0);
    expect(panels).toHaveLength(0);
    expect(shortcuts).toHaveLength(0);
    expect(importers).toHaveLength(0);
    expect(exporters).toHaveLength(0);
    expect(timelineOverlays).toHaveLength(0);
    expect(barButtons).toHaveLength(0);
    expect(openPanels).toHaveLength(0);
  });

  it("keeps other plugins' contributions intact when one disposes", () => {
    const a = uiHandleFor("plugin.a");
    const b = uiHandleFor("plugin.b");
    a.registerAction({ label: "A", run: () => {} });
    b.registerAction({ label: "B", run: () => {} });
    a.registerPanel({ id: "pa", title: "A", mount: () => {} }).open();
    b.registerPanel({ id: "pb", title: "B", mount: () => {} }).open();

    a.dispose();

    expect(actions.map((x) => x.pluginId)).toEqual(["plugin.b"]);
    expect(panels.map((x) => x.pluginId)).toEqual(["plugin.b"]);
    expect(openPanels.map((x) => x.pluginId)).toEqual(["plugin.b"]);
    b.dispose();
  });
});

describe("plugin track types", () => {
  it("rejects duplicates until the owning plugin is unloaded", () => {
    const def = {
      id: "flip",
      trackName: "Flip",
      pointName: "Flip point",
      fields: [],
    };
    expect(registerTrackType("plugin.a", def).ok).toBe(true);
    expect(hasTypedef("plugin.a:flip")).toBe(true);
    expect(registerTrackType("plugin.b", def).ok).toBe(true);

    const dup = registerTrackType("plugin.a", def);
    expect(dup.ok).toBe(false);
    expect(trackTypes).toHaveLength(2);

    dropPluginTrackTypes("plugin.a");
    expect(hasTypedef("plugin.a:flip")).toBe(false);
    expect(hasTypedef("plugin.b:flip")).toBe(true);
  });
});

describe("closeAllPluginPanels", () => {
  it("only closes the given plugin's panels", () => {
    openPanels.push({ pluginId: "a", uid: 1 }, { pluginId: "b", uid: 2 });
    closeAllPluginPanels("a");
    expect(openPanels).toEqual([{ pluginId: "b", uid: 2 }]);
  });
});
