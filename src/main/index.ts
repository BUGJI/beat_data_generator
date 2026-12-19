import { app, BrowserWindow, Menu } from "electron";
import { crashDumpsDir, installCrashReporter } from "./crash";
import { installIpc } from "./ipc";
import { loadLastDirs } from "./lastDirs";
import log, { setFileLogging } from "./logger";
import { installMarketManager } from "./market";
import { seedMetronomePresets } from "./metronome";
import { applyProxyMode } from "./network";
import { installPluginManager } from "./plugins";
import { installPluginStore } from "./pluginStore";
import { loadRecents } from "./recents";
import { getSettings, loadSettings } from "./settings";
import { checkUpdatesSilent } from "./updater";
import {
  createWindow,
  getMainWindow,
  isQuitAllowed,
  requestQuit,
} from "./windows";

/**
 * Main-process entry point: application lifecycle only. Everything else now
 * lives in focused modules (settings / recents / lastDirs / windowState /
 * metronome / files / windows / ipc / updater), wired together below.
 */

installCrashReporter();

/**
 * 双显卡笔记本上 Electron 默认选省电核显，但液态玻璃是持续 WebGL 合成。
 * 强制高性能独显会显著增加耗电，因此改成显式 opt-in：
 *   BDG_HIGH_PERFORMANCE_GPU=1 或启动参数 --high-performance-gpu
 * 必须在 ready 之前设置。
 */
if (
  process.env.BDG_HIGH_PERFORMANCE_GPU === "1" ||
  process.argv.includes("--high-performance-gpu")
) {
  app.commandLine.appendSwitch("force_high_performance_gpu");
}

app.whenReady().then(() => {
  loadSettings();
  seedMetronomePresets();
  setFileLogging(getSettings().logToFile === true);
  log.info(`[crash] dumps directory: ${crashDumpsDir()}`);
  loadLastDirs();
  loadRecents();
  installIpc();
  installPluginManager();
  installPluginStore();
  installMarketManager({ getSettings });
  void applyProxyMode(getSettings().proxyMode);
  checkUpdatesSilent();
  // remove the default app menu so pressing Alt no longer pops the File/Edit/View/Window bar
  Menu.setApplicationMenu(null);
  createWindow();

  app.on("before-quit", (e) => {
    if (isQuitAllowed() || getSettings().closeMode === "close") return;
    e.preventDefault();
    const w = getMainWindow();
    if (w) requestQuit(w);
  });

  app.on("activate", () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});

app.on("window-all-closed", () => {
  if (process.platform !== "darwin") app.quit();
});
