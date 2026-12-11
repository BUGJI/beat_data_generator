import { app } from "electron";
import { unlink } from "node:fs/promises";
import { join } from "node:path";

/** Crash-recovery snapshot shared by the renderer and the quit guard. */
export function recoveryPath(): string {
  return join(app.getPath("userData"), "recovery.json");
}

/** Delete the snapshot. A missing file already counts as cleared. */
export async function clearRecoverySnapshot(): Promise<void> {
  try {
    await unlink(recoveryPath());
  } catch {
    /* missing recovery is already clear */
  }
}
