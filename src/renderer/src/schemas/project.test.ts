import { describe, it, expect } from "vitest";
import {
  APP_ID,
  PROJECT_VERSION,
  BeatProjectSchema,
  parseProjectDocument,
} from "./project";
import projectV1 from "./__fixtures__/project-v1.json";
import projectV2 from "./__fixtures__/project-v2.json";

const v2 = (
  overrides: Record<string, unknown> = {},
): Record<string, unknown> => ({
  app: APP_ID,
  version: PROJECT_VERSION,
  name: "Song",
  baseBpm: 128,
  offsetMs: 12,
  audioName: "audio/song.mp3",
  audioMd5: "abc",
  bpmLocked: true,
  tracks: [{ id: "t1", name: "Track", color: "#fff" }],
  markers: [{ id: "m1", trackId: "t1", beat: 1.5 }],
  bpmPoints: [],
  notes: [],
  ...overrides,
});

describe("parseProjectDocument / rejection", () => {
  it("rejects input that is not a project", () => {
    expect(parseProjectDocument(null)).toBeNull();
    expect(parseProjectDocument(42)).toBeNull();
    expect(parseProjectDocument({})).toBeNull();
    expect(parseProjectDocument({ app: "other", markers: [] })).toBeNull();
    expect(parseProjectDocument({ app: APP_ID })).toBeNull();
  });
});

describe("parseProjectDocument / v2", () => {
  it("parses a valid v2 document", () => {
    const parsed = parseProjectDocument(v2());
    expect(parsed).not.toBeNull();
    expect(parsed!.doc.baseBpm).toBe(128);
    expect(parsed!.doc.offsetMs).toBe(12);
    expect(parsed!.doc.tracks).toHaveLength(1);
    expect(parsed!.doc.markers).toHaveLength(1);
    expect(parsed!.doc.markers[0]).toMatchObject({
      id: "m1",
      trackId: "t1",
      beat: 1.5,
    });
    expect(parsed!.doc.audioName).toBe("audio/song.mp3");
    expect(parsed!.doc.bpmLocked).toBe(true);
    expect(parsed!.doc.gridDiv).toBe(4);
  });

  it("keeps the global and per-point grid divisions", () => {
    const parsed = parseProjectDocument(
      v2({
        gridDiv: 8,
        bpmPoints: [
          { id: "p1", beat: 4, mode: "abs", value: 120, gridDiv: 16 },
          { id: "p2", beat: 8, mode: "abs", value: 120 },
        ],
      }),
    );
    expect(parsed!.doc.gridDiv).toBe(8);
    expect(parsed!.doc.bpmPoints[0].gridDiv).toBe(16);
    expect(parsed!.doc.bpmPoints[1].gridDiv).toBeUndefined();
  });

  it("drops an invalid grid override but keeps the BPM point", () => {
    const parsed = parseProjectDocument(
      v2({
        bpmPoints: [
          { id: "p1", beat: 4, mode: "abs", value: 120, gridDiv: "nope" },
          { id: "p2", beat: 8, mode: "abs", value: 120, gridDiv: -2 },
        ],
      }),
    );
    expect(parsed!.doc.bpmPoints).toHaveLength(2);
    expect(parsed!.doc.bpmPoints[0].gridDiv).toBeUndefined();
    expect(parsed!.doc.bpmPoints[1].gridDiv).toBeUndefined();
  });

  it("keeps base BPM positive and repairs missing optional fields", () => {
    const parsed = parseProjectDocument(
      v2({ baseBpm: 5000, audioName: undefined, audioMd5: undefined }),
    );
    expect(parsed).not.toBeNull();
    expect(parsed!.doc.baseBpm).toBe(5000);
    expect(parsed!.doc.audioName).toBeNull();
    expect(parsed!.doc.audioMd5).toBeNull();
  });

  it("recovers valid items and drops malformed ones", () => {
    const parsed = parseProjectDocument(
      v2({
        markers: [
          { id: "ok", trackId: "t1", beat: 1 },
          { id: "bad", trackId: "t1", beat: "nope" },
          { id: "neg", trackId: "t1", beat: -5 },
          {
            id: "badloop",
            trackId: "t1",
            beat: 2,
            loop: { interval: 0, count: 5 },
          },
          null,
        ],
      }),
    );
    expect(parsed).not.toBeNull();
    const ids = parsed!.doc.markers.map((m) => m.id);
    // the marker is kept even when its loop config is invalid; only the loop is dropped
    expect(ids).toEqual(["ok", "neg", "badloop"]);
    expect(parsed!.doc.markers[1].beat).toBe(0);
    expect(parsed!.doc.markers.every((m) => m.loop === undefined)).toBe(true);
  });

  it("drops markers whose track does not exist", () => {
    const parsed = parseProjectDocument(
      v2({
        markers: [
          { id: "ok", trackId: "t1", beat: 1 },
          { id: "ghost", trackId: "missing", beat: 2 },
        ],
      }),
    );
    expect(parsed!.doc.markers.map((m) => m.id)).toEqual(["ok"]);
  });

  it("falls back to a name derived from the audio file", () => {
    const parsed = parseProjectDocument(
      v2({ name: "", audioName: "C:/music/song.wav" }),
    );
    expect(parsed!.doc.name).toBe("song.wav");
  });
});

describe("parseProjectDocument / v1 migration", () => {
  it("converts absolute times into beats and keeps the legacy audio path", () => {
    const parsed = parseProjectDocument({
      app: APP_ID,
      markers: [
        { id: "m1", timeMs: 1000 },
        { id: "m2", timeMs: 2000 },
      ],
      bpm: 120,
      offsetMs: 0,
      audioPath: "C:/music/song.mp3",
    });
    expect(parsed).not.toBeNull();
    expect(parsed!.legacyAudioPath).toBe("C:/music/song.mp3");
    expect(parsed!.doc.version).toBe(PROJECT_VERSION);
    expect(parsed!.doc.gridDiv).toBe(4);
    expect(parsed!.doc.tracks).toHaveLength(1);
    expect(parsed!.doc.markers.map((m) => m.beat)).toEqual([2, 4]);
    expect(parsed!.doc.audioName).toBe("song.mp3");
    expect(parsed!.doc.name).toBe("untitled");
  });

  it("keeps a provided v1 name", () => {
    const parsed = parseProjectDocument({
      app: APP_ID,
      name: "Legacy",
      markers: [{ id: "m1", timeMs: 500 }],
    });
    expect(parsed!.doc.name).toBe("Legacy");
  });
});

describe("project compatibility fixtures", () => {
  it("migrates the representative v1 fixture into the current schema", () => {
    const parsed = parseProjectDocument(projectV1);
    expect(parsed).not.toBeNull();
    expect(parsed!.legacyAudioPath).toBe("C:/Music/legacy-song.mp3");
    expect(parsed!.doc).toMatchObject({
      version: PROJECT_VERSION,
      name: "Legacy Song",
      baseBpm: 120,
      offsetMs: 250,
      audioName: "legacy-song.mp3",
      audioMd5: "legacy-md5",
    });
    expect(parsed!.doc.tracks).toHaveLength(1);
    expect(parsed!.doc.markers.map((m) => m.beat)).toEqual([0, 2, 4]);
    expect(parsed!.doc.notes).toHaveLength(1);
    expect(parsed!.doc.notes[0]?.text).toBe("legacy note");
  });

  it("loads the v2 fixture and preserves plugin-owned track data", () => {
    const parsed = parseProjectDocument(projectV2);
    expect(parsed).not.toBeNull();
    const doc = parsed!.doc;
    expect(doc.beatsPerBar).toBe(3);
    expect(doc.gridDiv).toBe(8);
    expect(doc.bpmPoints).toHaveLength(2);
    expect(doc.bpmPoints[0]).toMatchObject({
      gridDiv: 16,
      beatsPerBar: 4,
    });

    const pluginTrack = doc.tracks.find((t) => t.id === "t-plugin");
    expect(pluginTrack?.type).toBe("dev.bdg.example-basic:flip");

    const pluginMarker = doc.markers.find((m) => m.id === "m-plugin");
    expect(pluginMarker?.attrs).toEqual({
      direction: "down",
      power: 5,
      nested: { tags: ["a", "b"], enabled: true },
      unknownFuture: 42,
    });
    expect(doc.markers.find((m) => m.id === "m-loop")?.loop).toEqual({
      interval: 1,
      count: 3,
      exclude: [2],
    });

    // Unknown fields outside the documented plugin-data slots are not
    // retained; fixtures pin that policy so it only changes deliberately.
    expect("futureTopLevel" in doc).toBe(false);
    expect(
      "futureTrackField" in (pluginTrack as unknown as Record<string, unknown>),
    ).toBe(false);
    expect(
      "futureMarkerField" in
        (doc.markers.find((m) => m.id === "m-loop") as unknown as Record<
          string,
          unknown
        >),
    ).toBe(false);
  });

  it("round-trips the v2 fixture without losing plugin data", () => {
    const first = parseProjectDocument(projectV2);
    expect(first).not.toBeNull();
    const reloaded = parseProjectDocument(
      JSON.parse(JSON.stringify(first!.doc)) as unknown,
    );
    expect(reloaded).not.toBeNull();
    expect(reloaded!.doc).toEqual(first!.doc);
  });

  it("rejects unsupported future project versions instead of guessing v1", () => {
    expect(
      parseProjectDocument({
        ...(projectV2 as Record<string, unknown>),
        version: PROJECT_VERSION + 1,
      }),
    ).toBeNull();
    expect(parseProjectDocument({ ...projectV1, version: 99 })).toBeNull();
  });
});

describe("BeatProjectSchema", () => {
  it("fills defaults for a minimal document", () => {
    const doc = BeatProjectSchema.parse({
      app: APP_ID,
      version: PROJECT_VERSION,
    });
    expect(doc.name).toBe("");
    expect(doc.baseBpm).toBe(120);
    expect(doc.offsetMs).toBe(0);
    expect(doc.gridDiv).toBe(4);
    expect(doc.audioName).toBeNull();
    expect(doc.tracks).toEqual([]);
    expect(doc.markers).toEqual([]);
    expect(doc.bpmPoints).toEqual([]);
    expect(doc.notes).toEqual([]);
  });
});
