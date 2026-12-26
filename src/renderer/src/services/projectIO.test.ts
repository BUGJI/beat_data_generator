import { beforeEach, describe, expect, it } from "vitest";
import { createPinia, setActivePinia } from "pinia";
import { useProjectStore } from "../stores/project";
import { selectSingleMarker } from "../stores/selection";
import { parseProjectDocument } from "../schemas/project";
import projectV2 from "../schemas/__fixtures__/project-v2.json";
import {
  duplicateCount,
  edlContent,
  exportLines,
  exportStats,
  projectJson,
  saveProjectQuick,
} from "./projectIO";

function setupProject() {
  const p = useProjectStore();
  p.name = "My Song";
  p.baseBpm = 120;
  p.offsetMs = 0;
  p.audioName = null;
  p.tracks = [
    { id: "t1", name: "Main", color: "#fff" },
    { id: "t2", name: "Alt", color: "#000" },
  ];
  p.markers = [];
  p.bpmPoints = [];
  p.notes = [];
  return p;
}

beforeEach(() => {
  setActivePinia(createPinia());
});

describe("exportLines", () => {
  it("exports sorted, de-duplicated millisecond timestamps", () => {
    const p = setupProject();
    p.markers = [
      { id: "m3", trackId: "t1", beat: 2 },
      { id: "m1", trackId: "t1", beat: 0 },
      { id: "m2", trackId: "t2", beat: 1 },
      { id: "dup", trackId: "t2", beat: 1 },
    ];
    expect(exportLines()).toEqual(["0.000", "500.000", "1000.000"]);
  });

  it("keeps duplicate timestamps when merging is disabled", () => {
    const p = setupProject();
    p.markers = [
      { id: "m3", trackId: "t1", beat: 2 },
      { id: "m1", trackId: "t1", beat: 0 },
      { id: "m2", trackId: "t2", beat: 1 },
      { id: "dup", trackId: "t2", beat: 1 },
    ];
    expect(exportLines({ mergeDuplicates: false })).toEqual([
      "0.000",
      "500.000",
      "500.000",
      "1000.000",
    ]);
    expect(duplicateCount("all")).toBe(1);
  });

  it("counts collisions caused by the chosen precision", () => {
    const p = setupProject();
    p.markers = [
      { id: "a", trackId: "t1", beat: 1 },
      { id: "b", trackId: "t2", beat: 1.0000004 },
    ];
    expect(duplicateCount("all", 3)).toBe(1);
    expect(exportLines({ mergeDuplicates: false })).toEqual([
      "500.000",
      "500.000",
    ]);
  });

  it("excludes hidden and plugin-typed tracks", () => {
    const p = setupProject();
    p.tracks = [
      { id: "t1", name: "Main", color: "#fff" },
      { id: "hidden", name: "H", color: "#fff", hidden: true },
      { id: "typed", name: "T", color: "#fff", type: "plug:x" },
    ];
    p.markers = [
      { id: "a", trackId: "t1", beat: 1 },
      { id: "b", trackId: "hidden", beat: 2 },
      { id: "c", trackId: "typed", beat: 3 },
    ];
    expect(exportLines()).toEqual(["500.000"]);
  });
});

describe("exportStats and export scope", () => {
  it("counts excluded hidden and plugin-typed markers", () => {
    const p = setupProject();
    p.tracks = [
      { id: "t1", name: "Main", color: "#fff" },
      { id: "hidden", name: "H", color: "#fff", hidden: true },
      { id: "typed", name: "T", color: "#fff", type: "plug:x" },
    ];
    p.markers = [
      { id: "a", trackId: "t1", beat: 1 },
      { id: "b", trackId: "hidden", beat: 2 },
      { id: "c", trackId: "typed", beat: 3 },
    ];

    expect(exportStats()).toEqual({
      total: 3,
      exportable: 1,
      hidden: 1,
      typed: 1,
      selected: 0,
      selectedExportable: 0,
    });
  });

  it("exports only the selected marker group", () => {
    const p = setupProject();
    p.markers = [
      { id: "a", trackId: "t1", beat: 0 },
      { id: "b", trackId: "t1", beat: 1 },
      { id: "child", trackId: "t1", beat: 2, parentId: "b" },
    ];
    selectSingleMarker("b");

    expect(exportLines({ scope: "selection" })).toEqual([
      "500.000",
      "1000.000",
    ]);
  });

  it("honours timestamp precision and EDL frame rate", () => {
    const p = setupProject();
    p.markers = [{ id: "a", trackId: "t1", beat: 1 }];

    expect(exportLines({ decimals: 1 })).toEqual(["500.0"]);
    expect(edlContent({ fps: 30 }).text).toContain("00:00:00:15");
  });
});

describe("edlContent", () => {
  it("is empty when there are no visible markers", () => {
    setupProject();
    const { count, text } = edlContent();
    expect(count).toBe(0);
    expect(text).toContain("TITLE: My Song");
    expect(text).toContain("FCM: NON-DROP FRAME");
  });

  it("emits one 1-frame CMX3600 event per distinct marker time", () => {
    const p = setupProject();
    p.audioName = "C:/music/song.mp3";
    p.markers = [
      { id: "a", trackId: "t1", beat: 0 },
      { id: "b", trackId: "t2", beat: 0 },
    ];
    const { count, text } = edlContent();
    expect(count).toBe(1);
    expect(text).toContain(
      "001  AX       V     C        00:00:00:00 00:00:00:01 00:00:00:00 00:00:00:01",
    );
    expect(text).toContain("* FROM CLIP NAME: song.mp3");
  });
});

describe("saveProjectQuick", () => {
  function mockWriteApi(): { resolve: (v: boolean) => void } {
    let resolve: (v: boolean) => void = () => {};
    window.api = {
      writeProjectFile: () =>
        new Promise<boolean>((r) => {
          resolve = r;
        }),
      recordRecent: async () => {},
    } as unknown as typeof window.api;
    return { resolve: (v) => resolve(v) };
  }

  it("marks the project clean when nothing changed during the write", async () => {
    const p = useProjectStore();
    p.name = "Song";
    p.projectPath = "C:/x/song.bdg";
    p.dirty = true;
    const api = mockWriteApi();

    const saving = saveProjectQuick();
    await Promise.resolve();
    api.resolve(true);
    await saving;

    expect(p.dirty).toBe(false);
  });

  it("keeps the project dirty when an edit lands during the write", async () => {
    const p = useProjectStore();
    p.name = "Song";
    p.projectPath = "C:/x/song.bdg";
    p.dirty = true;
    p.baseBpm = 120;
    const api = mockWriteApi();

    const saving = saveProjectQuick();
    await Promise.resolve();
    p.baseBpm = 999;
    api.resolve(true);
    await saving;

    expect(p.dirty).toBe(true);
  });

  it("keeps the project dirty when the write reports failure", async () => {
    const p = useProjectStore();
    p.name = "Song";
    p.projectPath = "C:/x/song.bdg";
    p.dirty = true;
    window.api = {
      writeProjectFile: async () => false,
      recordRecent: async () => {},
    } as unknown as typeof window.api;

    await saveProjectQuick();

    expect(p.dirty).toBe(true);
    expect(p.projectPath).toBe("C:/x/song.bdg");
  });
});

describe("projectJson", () => {
  it("round-trips through the project schema", () => {
    const p = setupProject();
    p.markers = [{ id: "m1", trackId: "t1", beat: 1.5 }];
    p.bpmPoints = [{ id: "b1", beat: 4, mode: "abs", value: 130 }];
    p.notes = [{ id: "n1", timeMs: 10, y: 5, text: "note" }];

    const raw = JSON.parse(projectJson()) as {
      version: number;
      beatsPerBar: number;
      markers: unknown[];
      bpmPoints: { value: number }[];
    };
    expect(raw.version).toBe(2);
    expect(raw.beatsPerBar).toBe(4);
    expect(raw.markers).toHaveLength(1);
    expect(raw.bpmPoints[0].value).toBe(130);
  });

  it("preserves plugin-owned tracks and attrs through save and reload", () => {
    const parsed = parseProjectDocument(projectV2);
    expect(parsed).not.toBeNull();
    const doc = parsed!.doc;
    const p = setupProject();
    p.name = doc.name;
    p.baseBpm = doc.baseBpm;
    p.offsetMs = doc.offsetMs;
    p.beatsPerBar = doc.beatsPerBar;
    p.gridDiv = doc.gridDiv;
    p.audioName = doc.audioName;
    p.audioMd5 = doc.audioMd5;
    p.bpmLocked = doc.bpmLocked === true;
    p.tracks = structuredClone(doc.tracks);
    p.markers = structuredClone(doc.markers);
    p.bpmPoints = structuredClone(doc.bpmPoints);
    p.notes = structuredClone(doc.notes);

    const saved = JSON.parse(projectJson()) as unknown;
    const reloaded = parseProjectDocument(saved);
    expect(reloaded).not.toBeNull();
    expect(reloaded!.doc).toEqual(doc);
  });
});
