import { beforeEach, describe, expect, it, vi } from "vitest";
import { createPinia, setActivePinia } from "pinia";

vi.mock("../engine", () => ({
  engine: {
    decode: async () => ({
      duration: 1,
      sampleRate: 44100,
      length: 10,
      numberOfChannels: 1,
      getChannelData: () => new Float32Array(10),
    }),
    load: () => {},
    stop: () => {},
    setLoop: () => {},
  },
  computePeaks: () => ({
    blockSamples: 512,
    minMax: new Float32Array(0),
    durationMs: 1000,
    sampleRate: 44100,
  }),
}));

vi.mock("./playback", () => ({ stop: () => {} }));

import type { RecoverySnapshot } from "@shared/ipc";
import { useProjectStore } from "../stores/project";
import {
  discardOfferRecovery,
  maybeOfferRecovery,
  projectJson,
  recoveryAvailable,
  recoveryOffer,
  reopenRecoveryOffer,
  snoozeOfferRecovery,
} from "./projectIO";

const state: { snapshot: RecoverySnapshot | null; disk: string | null } = {
  snapshot: null,
  disk: null,
};

const clearRecovery = vi.fn(async () => {});
const readRecovery = vi.fn(async () => state.snapshot);
const readTextFile = vi.fn(async () =>
  state.disk === null
    ? { canceled: true as const }
    : {
        canceled: false as const,
        filePath: "C:/work/song.bdg",
        content: state.disk,
      },
);

function setupProject(name = "Song"): void {
  const p = useProjectStore();
  p.name = name;
  p.tracks = [{ id: "t1", name: "Main", color: "#ffffff" }];
  p.markers = [];
  p.bpmPoints = [];
  p.notes = [];
}

function snapshotFor(content: string): RecoverySnapshot {
  return {
    savedAt: new Date("2026-12-11T01:18:52.000Z").toISOString(),
    projectPath: "C:/work/song.bdg",
    audioPath: null,
    content,
  };
}

beforeEach(() => {
  setActivePinia(createPinia());
  localStorage.clear();
  state.snapshot = null;
  state.disk = null;
  clearRecovery.mockClear();
  readRecovery.mockClear();
  readTextFile.mockClear();
  recoveryOffer.value = null;
  recoveryAvailable.value = false;
  window.api = {
    readRecovery,
    readTextFile,
    clearRecovery,
    recordRecent: async () => {},
    writeProjectFile: async () => true,
  } as unknown as typeof window.api;
});

describe("maybeOfferRecovery", () => {
  it("drops a snapshot that matches the project file on disk", async () => {
    setupProject();
    const content = projectJson();
    state.disk = content;
    state.snapshot = snapshotFor(content);

    await maybeOfferRecovery();

    expect(recoveryOffer.value).toBeNull();
    expect(recoveryAvailable.value).toBe(false);
    expect(clearRecovery).toHaveBeenCalledTimes(1);
  });

  it("offers a snapshot that differs from the file on disk", async () => {
    setupProject();
    state.disk = projectJson();
    useProjectStore().notes = [
      { id: "n1", timeMs: 0, y: 12, text: "unsaved note" },
    ];
    state.snapshot = snapshotFor(projectJson());

    await maybeOfferRecovery();

    expect(recoveryOffer.value).not.toBeNull();
    expect(recoveryOffer.value?.projectName).toBe("song.bdg");
    expect(recoveryOffer.value?.time).not.toBe("");
    expect(recoveryAvailable.value).toBe(true);
    expect(clearRecovery).not.toHaveBeenCalled();
  });

  it("drops a snapshot that cannot be parsed", async () => {
    state.snapshot = snapshotFor("{ not json");

    await maybeOfferRecovery();

    expect(recoveryOffer.value).toBeNull();
    expect(recoveryAvailable.value).toBe(false);
    expect(clearRecovery).toHaveBeenCalledTimes(1);
  });
});

describe("recovery prompt actions", () => {
  function prepareOffer(): void {
    setupProject();
    state.disk = projectJson();
    useProjectStore().notes = [
      { id: "n1", timeMs: 0, y: 12, text: "unsaved note" },
    ];
    state.snapshot = snapshotFor(projectJson());
  }

  it("does not reopen a snoozed snapshot", async () => {
    prepareOffer();
    await maybeOfferRecovery();
    expect(recoveryOffer.value).not.toBeNull();

    snoozeOfferRecovery();
    expect(recoveryOffer.value).toBeNull();
    expect(recoveryAvailable.value).toBe(true);

    await maybeOfferRecovery();
    expect(recoveryOffer.value).toBeNull();
    expect(recoveryAvailable.value).toBe(true);
  });

  it("can reopen a snoozed snapshot from the File menu", async () => {
    prepareOffer();
    await maybeOfferRecovery();
    snoozeOfferRecovery();

    reopenRecoveryOffer();

    expect(recoveryOffer.value?.projectName).toBe("song.bdg");
  });

  it("discarding clears both the prompt and the snapshot file", async () => {
    prepareOffer();
    await maybeOfferRecovery();

    discardOfferRecovery();

    expect(recoveryOffer.value).toBeNull();
    expect(recoveryAvailable.value).toBe(false);
    expect(clearRecovery).toHaveBeenCalled();
  });
});
