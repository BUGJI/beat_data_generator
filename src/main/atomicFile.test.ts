import {
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { writeTextAtomic } from "./atomicFile";

let dir: string | null = null;

function tempDir(): string {
  dir = mkdtempSync(join(tmpdir(), "bdg-atomic-"));
  return dir;
}

afterEach(() => {
  if (dir) rmSync(dir, { recursive: true, force: true });
  dir = null;
});

describe("writeTextAtomic", () => {
  it("writes a new file and replaces an existing one", () => {
    const root = tempDir();
    const path = join(root, "song.bdg");

    expect(writeTextAtomic(path, "first")).toBe(true);
    expect(readFileSync(path, "utf-8")).toBe("first");

    expect(writeTextAtomic(path, "second")).toBe(true);
    expect(readFileSync(path, "utf-8")).toBe("second");
    expect(readdirSync(root)).toEqual(["song.bdg"]);
  });

  it("keeps the original file when the rename fails", () => {
    const root = tempDir();
    const path = join(root, "song.bdg");
    writeFileSync(path, "original", "utf-8");

    const ok = writeTextAtomic(path, "partial", {
      writeFileSync: (p, data, enc) => writeFileSync(p, data, enc),
      renameSync: () => {
        throw new Error("simulated rename failure");
      },
      rmSync: (p, opts) => rmSync(p, opts),
    });

    expect(ok).toBe(false);
    expect(readFileSync(path, "utf-8")).toBe("original");
    expect(readdirSync(root)).toEqual(["song.bdg"]);
  });

  it("keeps the original file and cleans up when writing the temp file fails", () => {
    const root = tempDir();
    const path = join(root, "song.bdg");
    writeFileSync(path, "original", "utf-8");
    const cleanup = vi.fn();

    const ok = writeTextAtomic(path, "partial", {
      writeFileSync: () => {
        throw new Error("simulated disk full");
      },
      renameSync: () => {},
      rmSync: cleanup,
    });

    expect(ok).toBe(false);
    expect(cleanup).toHaveBeenCalledTimes(1);
    expect(readFileSync(path, "utf-8")).toBe("original");
  });

  it("returns false instead of throwing when the parent directory is missing", () => {
    const root = tempDir();
    expect(writeTextAtomic(join(root, "missing", "song.bdg"), "data")).toBe(
      false,
    );
  });
});
