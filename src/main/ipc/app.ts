import { BrowserWindow, clipboard, ipcMain } from "electron";
import type {
  IpcOpenWindowOptions,
  RecentProject,
  SettingsData,
  UpdateCheckResult,
  WelcomeAction,
  WindowChromeState,
  WindowControlAction,
} from "../../shared/ipc";
import { IPC } from "../../shared/ipc";
import { isAllowedExternalUrl } from "../../shared/navigation";
import { sanitizeSettings } from "../../shared/settings";
import { handle } from "../ipcHandle";
import { setMainLocale } from "../i18n";
import log, { setFileLogging } from "../logger";
import { applyProxyMode } from "../network";
import { addRecent, getRecents } from "../recents";
import {
  getSettings,
  persistSettings,
  setSettings,
  takeSettingsRecoveryNotice,
} from "../settings";
import { checkUpdatesNow, checkUpdatesSilent } from "../updater";
import {
  closeDevToolsAll,
  confirmQuitNow,
  getMainWindow,
  handleWelcomeAction,
  markMainReady,
  refreshWindowTitles,
  scheduleMainWindowRecreate,
  setRendererDirty,
  win,
  windowChromeState,
  windowUsesCustomTitleBar,
} from "../windows";

/** Settings, recents, app lifecycle, updates and miscellaneous window services. */
export function installAppIpc(): void {
  handle("recordRecent", (_e, filePath: string, title?: string): void => {
    addRecent(filePath, title);
  });

  handle("getRecents", (): RecentProject[] => getRecents());

  ipcMain.on(IPC.welcomeAction, (_e, payload: WelcomeAction) => {
    handleWelcomeAction(payload);
  });

  ipcMain.on(IPC.setDirty, (_e, dirty: boolean) => {
    setRendererDirty(dirty === true);
  });

  handle("confirmQuit", (): void => {
    confirmQuitNow();
  });

  handle("notifyAppReady", (): void => {
    markMainReady();
  });

  handle("getSettings", (): SettingsData => getSettings());

  handle("getSettingsNotice", () => takeSettingsRecoveryNotice());

  handle("updateSettings", (_e, patch: Partial<SettingsData>): SettingsData => {
    const before = getSettings();
    const wasLogging = before.logToFile === true;
    const wasName = before.appName;
    const wasProxy = before.proxyMode;
    const wasCheckUpdates = before.checkUpdates;
    const wasCustomTitleBar = before.customTitleBar === true;
    setSettings(sanitizeSettings({ ...before, ...patch }));
    persistSettings();
    const next = getSettings();
    setMainLocale(next.locale);
    if (next.proxyMode !== wasProxy) void applyProxyMode(next.proxyMode);
    if (next.appName !== wasName) refreshWindowTitles();
    // The frame is creation-time only: when the setting no longer matches the
    // live window, ask the renderer to snapshot the project, then rebuild.
    if (
      next.customTitleBar !== wasCustomTitleBar &&
      (next.customTitleBar === true) !== windowUsesCustomTitleBar()
    ) {
      const mainWin = getMainWindow();
      if (mainWin && !mainWin.isDestroyed()) {
        mainWin.webContents.send(IPC.windowChromeRequest, {
          customTitleBar: next.customTitleBar === true,
          applied: windowUsesCustomTitleBar(),
        });
      }
    }
    const isLogging = next.logToFile === true;
    if (isLogging !== wasLogging) {
      setFileLogging(isLogging);
      if (isLogging) log.info("file logging enabled");
    }
    if (!next.devEnabled) closeDevToolsAll();
    // Only kick a network check when the toggle is switched on, not on every
    // unrelated settings write (startup already checks once).
    if (next.checkUpdates && !wasCheckUpdates) checkUpdatesSilent();
    return next;
  });

  handle("toggleDevTools", (): void => {
    if (!getSettings().devEnabled) return;
    const w = win();
    if (!w) return;
    const wc = w.webContents;
    wc.closeDevTools();
    wc.openDevTools({ mode: "detach" });
  });

  handle("setZoom", (_e, factor: number): void => {
    const w = win();
    if (!w) return;
    const f = Math.min(1.5, Math.max(0.75, Number(factor) || 1));
    w.webContents.setZoomFactor(f);
  });

  handle("getWindowState", (event): WindowChromeState => {
    const w = BrowserWindow.fromWebContents(event.sender);
    return w && !w.isDestroyed()
      ? windowChromeState(w)
      : { maximized: false, fullscreen: false, focused: true };
  });

  handle(
    "windowControl",
    (event, action: WindowControlAction): WindowChromeState => {
      const w = BrowserWindow.fromWebContents(event.sender);
      if (!w || w.isDestroyed())
        return { maximized: false, fullscreen: false, focused: false };
      if (action === "minimize") {
        w.minimize();
      } else if (action === "toggleMaximize") {
        if (w.isFullScreen()) w.setFullScreen(false);
        else if (w.isMaximized()) w.unmaximize();
        else w.maximize();
      } else if (action === "close") {
        // Triggers the same close event / quit guard as the native frame.
        w.close();
      }
      return w.isDestroyed()
        ? { maximized: false, fullscreen: false, focused: false }
        : windowChromeState(w);
    },
  );

  handle("recreateWindow", (): boolean => scheduleMainWindowRecreate());

  handle(
    "checkForUpdates",
    (): Promise<UpdateCheckResult> => checkUpdatesNow(),
  );

  handle("writeClipboard", (_e, text: string): void => {
    clipboard.writeText(typeof text === "string" ? text : "");
  });

  handle("openWindow", (_e, opts: IpcOpenWindowOptions | undefined): void => {
    const url = typeof opts?.url === "string" ? opts.url : "";
    // Plugin windows carry no preload, but still must not run `javascript:`,
    // `data:` or other privileged/non-web schemes inside Electron.
    if (!isAllowedExternalUrl(url)) {
      log.warn(`blocked plugin window URL: ${url}`);
      return;
    }
    const width = Number(opts?.width);
    const height = Number(opts?.height);
    const w = new BrowserWindow({
      width: Number.isFinite(width) && width > 0 ? width : 900,
      height: Number.isFinite(height) && height > 0 ? height : 640,
      title: typeof opts?.title === "string" ? opts.title : "Plugin window",
      autoHideMenuBar: true,
      backgroundColor: "#101318",
      webPreferences: {
        sandbox: true,
        contextIsolation: true,
      },
    });
    w.webContents.setWindowOpenHandler(() => ({ action: "deny" }));
    void w.loadURL(url).catch(() => {
      w.close();
    });
  });
}
