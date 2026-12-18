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
 * 双显卡笔记本上 Electron 默认会选「省电」的核显，而 BDG 的液态玻璃是全屏
 * WebGL（base + top 两块画布每帧重绘），核显上实测只有 14~21fps，菜单形变
 * 这类 600ms 动画只剩十来个采样点，观感就是卡。声明用高性能独显，实测
 * iGPU(AMD 610M) 73ms/帧 → RTX 4070 4.2ms/帧。必须在 ready 之前设置。
 */
app.commandLine.appendSwitch("force_high_performance_gpu");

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
