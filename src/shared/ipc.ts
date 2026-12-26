import type { PluginEntry } from "./plugin";
import type { PanelLayout, PluginDataMap } from "./pluginData";
import type {
  MarketInstallResult,
  MarketPluginView,
  MarketProgress,
} from "./market";
import type { PingResult } from "./network";
import type { SettingsData, SettingsRecoveryNotice } from "./settings";

export type { SettingsData } from "./settings";

export interface AudioFileResult {
  filePath: string;
  name: string;
  size: number;
  data: Uint8Array;
  /** MD5 of the file bytes, computed during the same read (null when skipped). */
  md5?: string | null;
}

export interface TextFileResult {
  canceled: boolean;
  filePath?: string;
  content?: string;
}

/** A metronome sound inside the app's metronome folder. */
export interface MetronomeFile {
  /** Display label: the file name without its extension. */
  name: string;
  /** Actual file name (with extension) within the metronome folder. */
  file: string;
}

export interface SaveResult {
  canceled: boolean;
  filePath?: string;
}

/** Crash-recovery snapshot written periodically while the project is dirty. */
export interface RecoverySnapshot {
  savedAt: string;
  projectPath: string | null;
  audioPath: string | null;
  content: string;
}

export interface IpcFileFilter {
  name: string;
  extensions: string[];
}

export interface IpcOpenWindowOptions {
  url: string;
  title?: string;
  width?: number;
  height?: number;
}

export type CloseMode = "ask" | "minimize" | "close";

/** Actions exposed to the app-drawn title bar's window buttons. */
export type WindowControlAction = "minimize" | "toggleMaximize" | "close";

/** Live frame state of a window (drives the custom title bar's controls). */
export interface WindowChromeState {
  maximized: boolean;
  fullscreen: boolean;
  /** False while another window is focused, so the bar can dim like a native one. */
  focused: boolean;
}

/** Immutable per-window chrome facts available synchronously in the preload. */
export interface InitialWindowChrome {
  /** True when the window was created without the OS title bar. */
  customTitleBar: boolean;
  /** Main-process platform string (`process.platform`). */
  platform: string;
}

/** Main asks the renderer to save its project before recreating the window. */
export interface WindowChromeRequest {
  /** The title-bar setting the user just chose. */
  customTitleBar: boolean;
  /** The frame mode the current window actually has. */
  applied: boolean;
}

/**
 * Renderer argument passed by the main process when a window uses the
 * app-drawn title bar, so the preload can expose it before the first paint.
 */
export const CUSTOM_TITLEBAR_ARG = "--bdg-custom-titlebar";

export interface RecentProject {
  path: string;
  title: string;
}

/** Outcome of a user-triggered update check. */
export interface UpdateCheckResult {
  /** update = newer version found; current = up to date; unsupported = dev/unpackaged. */
  status: "update" | "current" | "unsupported" | "error";
  version?: string;
}

export interface IpcApi {
  openAudio: () => Promise<AudioFileResult | null>;
  readAudioFile: (filePath: string) => Promise<AudioFileResult | null>;
  openTextFile: () => Promise<TextFileResult>;
  saveTextFile: (defaultPath: string) => Promise<SaveResult>;
  saveProjectFile: (
    defaultPath: string,
    content: string,
  ) => Promise<SaveResult>;
  saveEDLFile: (defaultPath: string, content: string) => Promise<SaveResult>;
  getFilePath: (title: string) => Promise<string | null>;
  getSettings: () => Promise<SettingsData>;
  /** One-shot notice when settings had to be restored at startup; then null. */
  getSettingsNotice: () => Promise<SettingsRecoveryNotice | null>;
  updateSettings: (patch: Partial<SettingsData>) => Promise<SettingsData>;
  /** Manually check for app updates (About page); resolves with the outcome. */
  checkForUpdates: () => Promise<UpdateCheckResult>;
  toggleDevTools: () => Promise<void>;
  /** Set the main window's page zoom factor (1 = 100%). */
  setZoom: (factor: number) => Promise<void>;
  /** Read the current window's maximized / fullscreen state. */
  getWindowState: () => Promise<WindowChromeState>;
  /** Drive the native window frame from the app-drawn title bar. */
  windowControl: (action: WindowControlAction) => Promise<WindowChromeState>;
  /** Recreate the main window with the persisted title-bar frame setting. */
  recreateWindow: () => Promise<boolean>;
  /** Main asks the renderer to prepare a project snapshot before recreating. */
  onWindowChromeRequest: (
    cb: (request: WindowChromeRequest) => void,
  ) => () => void;
  /** Frame state pushes from the main process. */
  onWindowState: (cb: (state: WindowChromeState) => void) => () => void;
  /** Chrome facts for this window, available before the app mounts. */
  readonly initialWindowChrome: InitialWindowChrome;
  writeProjectFile: (filePath: string, content: string) => Promise<boolean>;
  writeRecovery: (snapshot: RecoverySnapshot) => Promise<boolean>;
  readRecovery: () => Promise<RecoverySnapshot | null>;
  clearRecovery: () => Promise<void>;
  readTextFile: (filePath: string) => Promise<TextFileResult>;
  /** Read an image file as a data URL for the app background (null when missing/too large). */
  readImageAsDataUrl: (filePath: string) => Promise<string | null>;
  computeMd5: (filePath: string) => Promise<string | null>;
  /** List the metronome sounds in the app's metronome folder. */
  listMetronomes: () => Promise<MetronomeFile[]>;
  /** Reveal (creating if needed) the metronome folder in the OS file manager. */
  openMetronomeFolder: () => Promise<void>;
  /** Read a metronome sound by file name; resolves null when missing. */
  readMetronome: (file: string) => Promise<AudioFileResult | null>;
  notifyAppReady: () => Promise<void>;
  recordRecent: (filePath: string, title?: string) => Promise<void>;
  getRecents: () => Promise<RecentProject[]>;
  welcomeAction: (payload: WelcomeAction) => void;
  onMainAction: (cb: (payload: WelcomeAction) => void) => () => void;
  /** List all discovered plugins with their enabled state. */
  listPlugins: () => Promise<PluginEntry[]>;
  /** Enable/disable a plugin; resolves with the updated full list. */
  setPluginEnabled: (id: string, enabled: boolean) => Promise<PluginEntry[]>;
  /** Re-scan plugin roots and (re)load enabled plugins; resolves with the list. */
  reloadPlugins: () => Promise<PluginEntry[]>;
  /** Raw source of an enabled plugin's renderer entry, or null. */
  readPluginRenderer: (id: string) => Promise<string | null>;
  /** Reveal the user plugins folder in the system file manager. */
  openPluginsFolder: () => Promise<void>;
  /** Route a free-form call to a plugin's main-process handler. */
  invokePlugin: (
    id: string,
    method: string,
    args: unknown[],
  ) => Promise<unknown>;
  /** Persisted key/value bag of every plugin (used to back `api.storage`). */
  getPluginData: () => Promise<PluginDataMap>;
  /** Replace one plugin's persisted key/value bag. */
  setPluginData: (
    id: string,
    data: Record<string, unknown>,
  ) => Promise<boolean>;
  /** Persisted floating-panel geometry, keyed by "<pluginId>:<panelId>". */
  getPluginPanelLayout: () => Promise<PanelLayout>;
  /** Replace the persisted floating-panel geometry. */
  setPluginPanelLayout: (layout: PanelLayout) => Promise<boolean>;
  /** Fired by the main process whenever the plugin set or its state changes. */
  onPluginsChanged: (cb: () => void) => () => void;
  /** Registry plugins merged with local install state (uses the cached index). */
  marketList: () => Promise<MarketPluginView[]>;
  /** Same as marketList but forces a registry re-fetch. */
  marketRefresh: () => Promise<MarketPluginView[]>;
  /** Download, verify and install a registry plugin (defaults to latest). */
  marketInstall: (id: string, version?: string) => Promise<MarketInstallResult>;
  /** Remove a marketplace-installed plugin; false when not managed. */
  marketUninstall: (id: string) => Promise<boolean>;
  /** Pick a local .zip and install it as a plugin; null when canceled. */
  installPluginZip: () => Promise<MarketInstallResult | null>;
  /** Measure latency to an https endpoint (gh-proxy mirror). */
  pingHost: (url: string) => Promise<PingResult>;
  /** Progress events for in-flight marketplace installs. */
  onMarketProgress: (cb: (p: MarketProgress) => void) => () => void;
  /** Generic native open picker for arbitrary extensions (plugin service). */
  pickFile: (title: string, filters: IpcFileFilter[]) => Promise<string | null>;
  /** Generic native save dialog; returns the chosen path, caller writes. */
  saveFileDialog: (
    title: string,
    defaultPath: string,
    filters: IpcFileFilter[],
  ) => Promise<SaveResult>;
  /** Write UTF-8 text to an absolute path (plugin service). */
  writeTextFile: (filePath: string, content: string) => Promise<boolean>;
  /** Read raw bytes from an absolute path; null when the file is missing. */
  readBinaryFile: (filePath: string) => Promise<Uint8Array | null>;
  /** Write raw bytes to an absolute path (audio export, plugin service). */
  writeBinaryFile: (filePath: string, data: Uint8Array) => Promise<boolean>;
  /** Open an extra window loading an arbitrary page (plugin service). */
  openWindow: (opts: IpcOpenWindowOptions) => Promise<void>;
  /** Copy plain text to the system clipboard. */
  writeClipboard: (text: string) => Promise<void>;
  /** Report whether the project has unsaved edits (drives the quit guard). */
  setDirty: (dirty: boolean) => void;
  /** Allow the pending quit to proceed (after the renderer saved). */
  confirmQuit: () => Promise<void>;
  /** Main asks the renderer to save before quitting; save then confirmQuit(). */
  onQuitRequest: (cb: () => void) => () => void;
}

export type WelcomeAction =
  | { type: "new"; path?: string | null }
  | { type: "open"; path?: string | null }
  | { type: "recent"; path: string };

/**
 * Single source of truth for IPC channel names, shared by the preload bridge and
 * the main-process handlers so the two sides cannot drift. Keys mirror the
 * `IpcApi` method they implement; the trailing keys are push/subscribe channels
 * rather than request/response.
 */
export const IPC = {
  openAudio: "audio:open",
  readAudioFile: "audio:read",
  openTextFile: "text:open",
  saveTextFile: "text:save",
  saveProjectFile: "text:saveAsTxt",
  saveEDLFile: "text:saveEdl",
  readTextFile: "text:read",
  // `IpcApi.writeTextFile` is an alias for this same handler (see preload).
  writeProjectFile: "text:write",
  writeRecovery: "recovery:write",
  readRecovery: "recovery:read",
  clearRecovery: "recovery:clear",
  readBinaryFile: "io:read-binary",
  writeBinaryFile: "io:write-binary",
  getFilePath: "file:path",
  getSettings: "settings:get",
  getSettingsNotice: "settings:notice",
  updateSettings: "settings:update",
  checkForUpdates: "updates:check",
  toggleDevTools: "dev:tools",
  setZoom: "ui:zoom",
  getWindowState: "window:state:get",
  windowControl: "window:control",
  recreateWindow: "window:recreate",
  computeMd5: "audio:md5",
  listMetronomes: "metronome:list",
  openMetronomeFolder: "metronome:open-folder",
  readMetronome: "metronome:read",
  notifyAppReady: "app:ready",
  readImageAsDataUrl: "image:read-data-url",
  recordRecent: "recents:add",
  getRecents: "recents:get",
  listPlugins: "plugins:list",
  setPluginEnabled: "plugins:set-enabled",
  reloadPlugins: "plugins:reload",
  readPluginRenderer: "plugins:renderer-source",
  openPluginsFolder: "plugins:open-folder",
  invokePlugin: "plugins:invoke",
  getPluginData: "plugins:data:get",
  setPluginData: "plugins:data:set",
  getPluginPanelLayout: "plugins:panel-layout:get",
  setPluginPanelLayout: "plugins:panel-layout:set",
  marketList: "plugins:market:list",
  marketRefresh: "plugins:market:refresh",
  marketInstall: "plugins:market:install",
  marketUninstall: "plugins:market:uninstall",
  installPluginZip: "plugins:market:install-zip",
  pingHost: "network:ping",
  pickFile: "io:pick",
  saveFileDialog: "io:save",
  openWindow: "win:open",
  writeClipboard: "clipboard:write",
  setDirty: "app:set-dirty",
  confirmQuit: "app:confirm-quit",
  // push / subscription channels
  welcomeAction: "welcome:action",
  pluginChanged: "plugin:changed",
  marketProgress: "plugin:market:progress",
  quitRequest: "app:quit-request",
  windowState: "window:state",
  windowChromeRequest: "window:chrome-request",
} as const;

/** Keys of {@link IPC} that are push/subscription channels, not request/response. */
export type IpcEventKey =
  | "welcomeAction"
  | "pluginChanged"
  | "marketProgress"
  | "quitRequest"
  | "windowState"
  | "windowChromeRequest";

/**
 * Keys of {@link IPC} that implement an `IpcApi` request/response method. The
 * `keyof IpcApi` intersection keeps the table honest: adding an entry whose key
 * is not an `IpcApi` method is a compile error where the typed handler is used.
 */
export type IpcMethodKey = Exclude<keyof typeof IPC, IpcEventKey | "setDirty"> &
  keyof IpcApi;
