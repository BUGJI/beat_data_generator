import { app, BrowserWindow, dialog } from "electron";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import {
  CUSTOM_TITLEBAR_ARG,
  IPC,
  type WelcomeAction,
  type WindowChromeState,
} from "../shared/ipc";
import { isAllowedAppNavigation } from "../shared/navigation";
import {
  buildCssVars,
  isLightColor,
  normalizeHex,
  resolveTheme,
  type ThemeOverrides,
} from "../shared/theme";
import { logCrashDump } from "./crash";
import { PROJECT_FILTERS } from "./files";
import { mt } from "./i18n";
import { lastDirDefault, rememberDir } from "./lastDirs";
import log from "./logger";
import { clearRecoverySnapshot } from "./recovery";
import { appTitle, getSettings } from "./settings";
import { loadWindowState, saveWindowState } from "./windowState";

/**
 * Owns the main and welcome windows, the dialogs they open, and the
 * welcome-action handoff. Feature code asks for the current window through
 * {@link win} instead of touching BrowserWindow state directly.
 */

let mainWindow: BrowserWindow | null = null;
let welcomeWindow: BrowserWindow | null = null;
let mainReady = false;
let allowQuit = false;
/** Last dirty flag reported by the renderer, used by the quit guard. */
let rendererDirty = false;
let welcomeCreated = false;
let welcomeDialogOpen = false;
let welcomeFallbackTimer: ReturnType<typeof setTimeout> | null = null;
const pendingWelcome: WelcomeAction[] = [];
/** Frame mode of the live main window (BrowserWindow frame is creation-time). */
let mainWindowUsesCustomTitleBar = false;
let mainWindowRecreating = false;

export function getMainWindow(): BrowserWindow | null {
  return mainWindow;
}

/** Whether the live main window hides the OS title bar. */
export function windowUsesCustomTitleBar(): boolean {
  return mainWindowUsesCustomTitleBar;
}

/** Snapshot of a window's frame state for the app-drawn title bar. */
export function windowChromeState(w: BrowserWindow): WindowChromeState {
  const alive = !w.isDestroyed();
  return {
    maximized: alive && w.isMaximized(),
    fullscreen: alive && w.isFullScreen(),
    focused: alive && w.isFocused(),
  };
}

function notifyWindowChromeState(w: BrowserWindow): void {
  if (w.isDestroyed()) return;
  w.webContents.send(IPC.windowState, windowChromeState(w));
}

interface RestoreWindowState {
  x?: number;
  y?: number;
  width: number;
  height: number;
  maximized: boolean;
  fullscreen?: boolean;
}

interface CreateWindowOptions {
  /** Bounds/maximized state captured from a window being recreated. */
  restoreState?: RestoreWindowState;
  /** Keep the welcome window flow untouched when replacing the main window. */
  skipWelcome?: boolean;
}

/** Send a push-channel payload to every live window (never throws). */
export function broadcastToAllWindows(
  channel: string,
  payload?: unknown,
): void {
  for (const w of BrowserWindow.getAllWindows()) {
    if (!w.isDestroyed()) w.webContents.send(channel, payload);
  }
}

/**
 * Absolute URL of a renderer page, matching how it is actually loaded: the dev
 * server when `ELECTRON_RENDERER_URL` is set, otherwise the packaged file.
 */
function rendererPageUrl(page: string): string {
  const dev = process.env.ELECTRON_RENDERER_URL;
  if (dev) {
    const base = dev.endsWith("/") ? dev : `${dev}/`;
    return new URL(page, base).href;
  }
  return pathToFileURL(join(__dirname, `../renderer/${page}`)).href;
}

export function isQuitAllowed(): boolean {
  return allowQuit;
}

/**
 * The window dialogs should attach to: the main window when it is alive, else
 * the focused window, else any window. Preferring `mainWindow` avoids attaching
 * a dialog to the welcome / a plugin window when those happen to be enumerated
 * first.
 */
export function win(): BrowserWindow | null {
  if (mainWindow && !mainWindow.isDestroyed()) return mainWindow;
  return (
    BrowserWindow.getFocusedWindow() ?? BrowserWindow.getAllWindows()[0] ?? null
  );
}

export function closeDevToolsAll(): void {
  for (const w of BrowserWindow.getAllWindows()) w.webContents.closeDevTools();
}

export function refreshWindowTitles(): void {
  if (mainWindow && !mainWindow.isDestroyed()) mainWindow.setTitle(appTitle());
  if (welcomeWindow && !welcomeWindow.isDestroyed())
    welcomeWindow.setTitle(appTitle());
}

function deliverWelcomeAction(action: WelcomeAction): void {
  if (mainReady && mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.webContents.send(IPC.welcomeAction, action);
  } else {
    pendingWelcome.push(action);
  }
}

export function markMainReady(): void {
  mainReady = true;
  if (pendingWelcome.length) {
    const pending = pendingWelcome.splice(0, pendingWelcome.length);
    for (const payload of pending) deliverWelcomeAction(payload);
  }
}

/** Route a welcome-window action to the editor, closing the welcome first. */
export function handleWelcomeAction(payload: WelcomeAction): void {
  if (!(payload && typeof payload === "object" && "type" in payload)) {
    welcomeWindow?.close();
    welcomeWindow = null;
    mainWindow?.focus();
    return;
  }
  // close & focus first so any native dialog never stacks under the welcome
  welcomeWindow?.close();
  welcomeWindow = null;
  mainWindow?.focus();
  if (welcomeDialogOpen) return;
  if (payload.type === "new") {
    // keep the save dialog in main: guaranteed to appear, defaults to the last
    // used project folder and remembers the new one on success.
    welcomeDialogOpen = true;
    void showNewProjectDialog()
      .then((path) => {
        if (path) deliverWelcomeAction({ type: "new", path });
      })
      .finally(() => {
        welcomeDialogOpen = false;
      });
    return;
  }
  if (payload.type === "open") {
    // the open picker is also main-side so it always shows, even if the
    // renderer has not mounted / bound its welcome listener yet.
    welcomeDialogOpen = true;
    void showOpenProjectDialog()
      .then((path) => {
        if (path) deliverWelcomeAction({ type: "open", path });
      })
      .finally(() => {
        welcomeDialogOpen = false;
      });
    return;
  }
  // recent -> the renderer reads that file itself
  deliverWelcomeAction(payload);
}

/** Native "Save new project" dialog. Returns chosen path or null when cancelled. */
export async function showNewProjectDialog(): Promise<string | null> {
  const w = mainWindow && !mainWindow.isDestroyed() ? mainWindow : win();
  if (!w || w.isDestroyed()) return null;
  const base = "untitled.bdg";
  const dir = lastDirDefault("project");
  const r = await dialog.showSaveDialog(w, {
    title: mt("saveNewProject"),
    defaultPath: dir ? join(dir, base) : base,
    filters: PROJECT_FILTERS,
  });
  if (r.canceled || !r.filePath) return null;
  rememberDir("project", r.filePath);
  return r.filePath;
}

/** Native "Open project" dialog. Returns chosen path or null when cancelled. */
export async function showOpenProjectDialog(): Promise<string | null> {
  const w = mainWindow && !mainWindow.isDestroyed() ? mainWindow : win();
  if (!w || w.isDestroyed()) return null;
  const r = await dialog.showOpenDialog(w, {
    title: mt("openProject"),
    defaultPath: lastDirDefault("project"),
    filters: PROJECT_FILTERS,
    properties: ["openFile"],
  });
  if (r.canceled || r.filePaths.length === 0) return null;
  rememberDir("project", r.filePaths[0]);
  return r.filePaths[0];
}

/** Update the quit-guard dirty flag from the renderer. */
export function setRendererDirty(dirty: boolean): void {
  rendererDirty = dirty === true;
}

/** Called by the renderer once a save-before-quit has completed. */
export function confirmQuitNow(): void {
  allowQuit = true;
  app.quit();
}

export function requestQuit(w: BrowserWindow): void {
  const mode = getSettings().closeMode;
  if (mode === "close") {
    allowQuit = true;
    app.quit();
    return;
  }
  if (mode === "minimize") {
    if (!w.isMinimized()) w.minimize();
    return;
  }
  if (rendererDirty) {
    // ask about unsaved work first; "save" hands off to the renderer so the
    // project is written through the normal save path (dialog for new files).
    void dialog
      .showMessageBox(w, {
        type: "warning",
        title: appTitle(),
        message: mt("unsavedMessage"),
        detail: mt("unsavedDetail"),
        buttons: [mt("saveAndQuit"), mt("discardAndQuit"), mt("cancelButton")],
        defaultId: 0,
        cancelId: 2,
        noLink: true,
      })
      .then(({ response }) => {
        if (response === 0) {
          if (mainWindow && !mainWindow.isDestroyed())
            mainWindow.webContents.send(IPC.quitRequest);
        } else if (response === 1) {
          // The user explicitly discarded the unsaved work, so the snapshot
          // must not be offered again on the next launch.
          void clearRecoverySnapshot().finally(() => {
            allowQuit = true;
            app.quit();
          });
        }
      });
    return;
  }
  // ask
  void dialog
    .showMessageBox(w, {
      type: "question",
      title: appTitle(),
      message: mt("quitMessage", { name: appTitle() }),
      detail: "",
      buttons: [mt("quitButton"), mt("cancelButton")],
      defaultId: 1,
      cancelId: 1,
      noLink: true,
    })
    .then(({ response }) => {
      if (response === 0) {
        allowQuit = true;
        app.quit();
      }
    });
}

function scheduleWelcomeWindow(): void {
  if (welcomeCreated || !getSettings().showWelcome) return;
  const poll = setInterval(() => {
    if (mainReady) {
      clearInterval(poll);
      if (welcomeFallbackTimer) {
        clearTimeout(welcomeFallbackTimer);
        welcomeFallbackTimer = null;
      }
      createWelcomeWindow();
    }
  }, 200);
  welcomeFallbackTimer = setTimeout(() => {
    clearInterval(poll);
    welcomeFallbackTimer = null;
    createWelcomeWindow();
  }, 5000);
}

/**
 * The theme + appearance values the welcome window needs for its first paint.
 * Sent through the page query so the renderer can apply them synchronously,
 * before the window is shown, instead of flashing the default dark palette.
 */
function welcomeThemeBootstrap(): {
  vars: Record<string, string>;
  light: boolean;
} {
  const s = getSettings();
  const spec = resolveTheme(s.themePreset, s.themeOverrides as ThemeOverrides);
  return {
    vars: {
      ...buildCssVars(spec),
      "--bdg-radius": `${s.uiRadius}px`,
      "--bdg-panel-alpha": `${s.surfaceOpacity / 100}`,
      "--bdg-font-scale": `${s.uiFontScale / 100}`,
      "--bdg-shadow": `rgba(0, 0, 0, ${s.uiShadow / 100})`,
    },
    light: isLightColor(spec.bg),
  };
}

function createWelcomeWindow(): void {
  if (welcomeCreated || welcomeWindow) return;
  welcomeCreated = true;
  const s = getSettings();
  const theme = welcomeThemeBootstrap();
  welcomeWindow = new BrowserWindow({
    width: 660,
    height: 520,
    resizable: false,
    minimizable: false,
    maximizable: false,
    fullscreenable: false,
    autoHideMenuBar: true,
    show: false,
    backgroundColor: normalizeHex(theme.vars["--bdg-bg"] ?? "") ?? "#0d0d0e",
    title: appTitle(),
    webPreferences: {
      preload: join(__dirname, "../preload/index.js"),
      sandbox: true,
      contextIsolation: true,
      zoomFactor: Math.min(1.5, Math.max(0.75, s.uiZoom / 100)),
    },
  });
  let showTimer: ReturnType<typeof setTimeout> | null = setTimeout(
    showWelcome,
    1500,
  );
  function showWelcome(): void {
    if (showTimer) {
      clearTimeout(showTimer);
      showTimer = null;
    }
    if (welcomeWindow && !welcomeWindow.isDestroyed()) welcomeWindow.show();
  }
  welcomeWindow.once("ready-to-show", showWelcome);
  welcomeWindow.on("closed", () => {
    if (showTimer) clearTimeout(showTimer);
    welcomeWindow = null;
  });
  const query = {
    theme: JSON.stringify(theme.vars),
    light: theme.light ? "1" : "0",
  };
  if (process.env.ELECTRON_RENDERER_URL) {
    const url = new URL(rendererPageUrl("welcome.html"));
    url.searchParams.set("theme", query.theme);
    url.searchParams.set("light", query.light);
    void welcomeWindow.loadURL(url.toString());
  } else {
    void welcomeWindow.loadFile(join(__dirname, "../renderer/welcome.html"), {
      query,
    });
  }
}

/**
 * Rebuild the main window so a changed title-bar frame setting takes effect.
 * Returns false when the live window already uses the requested frame (for
 * example when the user toggled the setting back while saving).
 */
export function scheduleMainWindowRecreate(): boolean {
  const w = mainWindow;
  if (!w || w.isDestroyed() || mainWindowRecreating) return false;
  const target = getSettings().customTitleBar === true;
  if (target === mainWindowUsesCustomTitleBar) return false;
  const bounds = w.getNormalBounds();
  const restoreState: RestoreWindowState = {
    x: bounds.x,
    y: bounds.y,
    width: bounds.width,
    height: bounds.height,
    maximized: w.isMaximized(),
    fullscreen: w.isFullScreen(),
  };
  // Defer so the invoke reply reaches the renderer before its window closes.
  // Always rebuild once requested, even if the setting was toggled back in the
  // meantime: the new window reads the latest setting and still consumes the
  // project restore handoff instead of leaving a stale snapshot behind.
  setTimeout(() => {
    if (mainWindow !== w || w.isDestroyed() || mainWindowRecreating) return;
    recreateMainWindow(restoreState);
  }, 30);
  return true;
}

function recreateMainWindow(restoreState: RestoreWindowState): void {
  if (mainWindowRecreating) return;
  mainWindowRecreating = true;
  const old = mainWindow;
  try {
    // Create the replacement first so there is never a moment with zero
    // windows (which would trigger window-all-closed and quit the app). The
    // new window stays hidden until ready-to-show while the old one is gone.
    createWindow({ restoreState, skipWelcome: true });
    if (old && !old.isDestroyed()) old.destroy();
  } catch (err) {
    mainWindowRecreating = false;
    log.error("recreate main window failed", err);
  }
}

export function createWindow(options: CreateWindowOptions = {}): void {
  const settings = getSettings();
  const customTitleBar = settings.customTitleBar === true;
  const isMac = process.platform === "darwin";
  const state =
    options.restoreState ?? loadWindowState(settings.rememberWindow);
  const restoreFullscreen = options.restoreState?.fullscreen === true;
  const win = new BrowserWindow({
    x: state?.x,
    y: state?.y,
    width: state?.width ?? 1360,
    height: state?.height ?? 860,
    minWidth: 1024,
    minHeight: 660,
    show: false,
    // When customTitleBar is on, the OS title bar is hidden and TopBar doubles
    // as the title bar + window controls (TitleBarControls.vue). macOS keeps
    // its native traffic lights: hiddenInset hides the title bar strip but
    // leaves the red/yellow/green buttons over the renderer's title strip.
    frame: isMac ? true : !customTitleBar,
    ...(isMac && customTitleBar
      ? {
          titleBarStyle: "hiddenInset" as const,
          // Center the 12px traffic lights in the 48px merged toolbar
          // (--bdg-toolbar-h): (48 - 12) / 2 = 18.
          trafficLightPosition: { x: 12, y: 18 },
        }
      : {}),
    autoHideMenuBar: true,
    backgroundColor: "#0d0d0e",
    title: appTitle(),
    webPreferences: {
      preload: join(__dirname, "../preload/index.js"),
      sandbox: true,
      contextIsolation: true,
      // Lets the preload expose the actual frame mode before the first paint.
      additionalArguments: customTitleBar ? [CUSTOM_TITLEBAR_ARG] : [],
      // Restore the persisted interface zoom (setZoomFactor keeps it applied
      // for the lifetime of the window; the renderer updates it at runtime).
      zoomFactor: Math.min(1.5, Math.max(0.75, settings.uiZoom / 100)),
      // Keep rAF/timers alive while minimized so playback-driven work (metronome
      // clicks, follow scroll, beat flashes) keeps running instead of pausing
      // and then firing everything at once on restore.
      backgroundThrottling: false,
    },
  });
  mainWindow = win;
  mainWindowUsesCustomTitleBar = customTitleBar;
  mainWindowRecreating = false;

  win.on("ready-to-show", () => {
    if (win.isDestroyed()) return;
    win.show();
    if (restoreFullscreen) win.setFullScreen(true);
    else if (state?.maximized) win.maximize();
    if (!options.skipWelcome) scheduleWelcomeWindow();
  });

  const pushChromeState = (): void => notifyWindowChromeState(win);
  win.on("maximize", pushChromeState);
  win.on("unmaximize", pushChromeState);
  win.on("enter-full-screen", pushChromeState);
  win.on("leave-full-screen", pushChromeState);
  win.on("focus", pushChromeState);
  win.on("blur", pushChromeState);

  win.on("close", (e) => {
    if (allowQuit) saveWindowState(win, getSettings().rememberWindow);
    if (allowQuit) return;
    e.preventDefault();
    requestQuit(win);
  });

  win.on("closed", () => {
    if (mainWindow === win) {
      mainWindow = null;
      mainWindowUsesCustomTitleBar = false;
    }
  });

  win.webContents.setWindowOpenHandler(() => ({ action: "deny" }));

  // The preload bridge is attached to this window for its whole lifetime, so a
  // page-initiated navigation to any other document would hand the full IpcApi
  // to foreign content. Only the exact page the window was loaded with is
  // admitted; in-page hash changes do not emit `will-navigate` and still work.
  const devUrl = process.env.ELECTRON_RENDERER_URL;
  const rendererDir = join(__dirname, "../renderer");
  const appPageUrl =
    devUrl ?? pathToFileURL(join(rendererDir, "index.html")).href;
  /* The Vite dev server serves the selector page at both `/` and
     `/index.html`; theme switches navigate to `./index.html`. */
  const appPageUrls = devUrl
    ? [devUrl, new URL("index.html", devUrl).href]
    : [appPageUrl];
  /* The theme selector page and the two renderer variants are the only
     in-app documents the window may navigate between. */
  const variantUrls = devUrl
    ? [new URL("glass.html", devUrl).href, new URL("classic.html", devUrl).href]
    : [
        pathToFileURL(join(rendererDir, "glass.html")).href,
        pathToFileURL(join(rendererDir, "classic.html")).href,
      ];
  const allowedAppUrls = [...appPageUrls, ...variantUrls];
  win.webContents.on("will-navigate", (event, url) => {
    if (isAllowedAppNavigation(url, allowedAppUrls)) return;
    event.preventDefault();
    log.warn(`blocked renderer navigation: ${url}`);
  });

  win.webContents.on(
    "render-process-gone",
    (_e, details: { reason: string; exitCode: number }) => {
      log.error(
        `renderer gone: reason=${details.reason} exitCode=${details.exitCode}`,
      );
      // Crashpad finishes writing the minidump just after the process exits.
      setTimeout(logCrashDump, 1500);
    },
  );

  // Route renderer console output into the log file even in production, so a
  // build without DevTools still leaves a trail. Handles both the legacy
  // (event, level, message) and current (event, details) payloads.
  win.webContents.on("console-message", ((...args: unknown[]) => {
    const arg = args[1] as
      | { level?: string | number; message?: string }
      | number
      | undefined;
    let level: string | number | undefined;
    let message: string;
    if (arg && typeof arg === "object" && "message" in arg) {
      level = arg.level ?? undefined;
      message = arg.message ?? "";
    } else {
      level = arg as number | undefined;
      message = String(args[2] ?? "");
    }
    const text = `[renderer] ${String(message)}`;
    if (level === 3 || level === "error") log.error(text);
    else if (level === 2 || level === "warning") log.warn(text);
    else if (!app.isPackaged) log.info(text);
  }) as (event: unknown, level: number, message: string) => void);

  if (devUrl) {
    win.loadURL(devUrl);
  } else {
    win.loadFile(join(__dirname, "../renderer/index.html"));
  }
}
