import { renameSync, rmSync, writeFileSync } from "node:fs";

/**
 * Atomic text-file write used for user project data.
 *
 * The payload is written to a sibling temp file first and moved into place only
 * after that succeeds, so a failed or partial write leaves the previous file
 * untouched. `ops` is injectable so tests can simulate failures without
 * touching real permissions or disks.
 */

export interface AtomicFileOps {
  writeFileSync: (path: string, data: string, encoding: BufferEncoding) => void;
  renameSync: (oldPath: string, newPath: string) => void;
  rmSync: (path: string, options?: { force?: boolean }) => void;
}

let tempSeq = 0;

const DEFAULT_OPS: AtomicFileOps = {
  writeFileSync: (path, data, encoding) => writeFileSync(path, data, encoding),
  renameSync: (oldPath, newPath) => renameSync(oldPath, newPath),
  rmSync: (path, options) => rmSync(path, options),
};

export function writeTextAtomic(
  filePath: string,
  content: string,
  ops: AtomicFileOps = DEFAULT_OPS,
): boolean {
  const tmp = `${filePath}.tmp-${process.pid}-${++tempSeq}`;
  try {
    ops.writeFileSync(tmp, content, "utf-8");
    ops.renameSync(tmp, filePath);
    return true;
  } catch {
    try {
      ops.rmSync(tmp, { force: true });
    } catch {
      /* temp file may not exist */
    }
    return false;
  }
}
