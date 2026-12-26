import { i18n } from "../i18n";
import {
  discardReloadHandoff,
  saveProjectSnapshotForReload,
} from "../theme-runtime";
import { toast } from "../ui/toast";
import { flushSettings, patchSettings } from "./settingsPersistence";

/**
 * Title-bar frame handoff.
 *
 * Electron can only choose `frame` when a BrowserWindow is created, so the
 * setting change goes: renderer switch -> main `updateSettings` -> main asks
 * the renderer (via `windowChromeRequest`) to snapshot the current project ->
 * renderer calls `recreateWindow()` -> main rebuilds the window with the new
 * frame and the new page restores the snapshot. If the snapshot cannot be
 * written, the setting is reverted so it never drifts from the live frame.
 */
export function bindWindowChromeRequests(): () => void {
  if (
    typeof window === "undefined" ||
    typeof window.api?.onWindowChromeRequest !== "function"
  ) {
    return () => {};
  }
  let pending = false;
  return window.api.onWindowChromeRequest(async (request) => {
    if (pending) return;
    pending = true;
    try {
      if (document.querySelector("[data-recovery-prompt]")) {
        throw new Error("recovery prompt is waiting");
      }
      const saved = await saveProjectSnapshotForReload();
      if (!saved) throw new Error("recovery snapshot failed");
      const started = await window.api.recreateWindow();
      if (!started) discardReloadHandoff();
    } catch {
      // Keep the persisted setting honest with the frame still on screen.
      patchSettings({ customTitleBar: request.applied });
      flushSettings();
      toast.error(i18n.global.t("settings.general.customTitleBarApplyFailed"));
    } finally {
      pending = false;
    }
  });
}
