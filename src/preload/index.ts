import { contextBridge, ipcRenderer } from "electron";
import {
  CUSTOM_TITLEBAR_ARG,
  IPC,
  type InitialWindowChrome,
  type IpcApi,
  type WelcomeAction,
  type WindowChromeRequest,
  type WindowChromeState,
} from "../shared/ipc";
import type { MarketProgress } from "../shared/market";

type RequestMethod = Exclude<
  keyof IpcApi,
  | "welcomeAction"
  | "onMainAction"
  | "onPluginsChanged"
  | "onMarketProgress"
  | "onWindowState"
  | "onWindowChromeRequest"
  | "initialWindowChrome"
  | "setDirty"
  | "onQuitRequest"
>;

/**
 * Request/response channels are derived from the shared `IPC` table, whose keys
 * mirror `IpcApi` method names. Only the push channels and `setDirty` are
 * excluded, plus the `writeTextFile` alias (it reuses `writeProjectFile`'s
 * handler, which has the same signature). Adding a method now only needs a
 * shared entry instead of a third hand-written table here.
 */
const EVENT_CHANNEL_KEYS = new Set<string>([
  "welcomeAction",
  "pluginChanged",
  "marketProgress",
  "quitRequest",
  "windowState",
  "windowChromeRequest",
]);

const REQUEST_CHANNELS = (() => {
  const out: Record<string, string> = {};
  for (const [key, channel] of Object.entries(IPC)) {
    if (key === "setDirty" || EVENT_CHANNEL_KEYS.has(key)) continue;
    out[key] = channel;
  }
  out.writeTextFile = IPC.writeProjectFile;
  return out as Record<RequestMethod, string>;
})();

function onMainAction(cb: (payload: WelcomeAction) => void): () => void {
  const listener = (_e: unknown, payload: WelcomeAction): void => cb(payload);
  ipcRenderer.on(IPC.welcomeAction, listener);
  return () => ipcRenderer.removeListener(IPC.welcomeAction, listener);
}

function onMarketProgress(cb: (p: MarketProgress) => void): () => void {
  const listener = (_e: unknown, payload: MarketProgress): void => cb(payload);
  ipcRenderer.on(IPC.marketProgress, listener);
  return () => ipcRenderer.removeListener(IPC.marketProgress, listener);
}

function onPluginsChanged(cb: () => void): () => void {
  const listener = (): void => cb();
  ipcRenderer.on(IPC.pluginChanged, listener);
  return () => ipcRenderer.removeListener(IPC.pluginChanged, listener);
}

function onQuitRequest(cb: () => void): () => void {
  const listener = (): void => cb();
  ipcRenderer.on(IPC.quitRequest, listener);
  return () => ipcRenderer.removeListener(IPC.quitRequest, listener);
}

function onWindowState(cb: (state: WindowChromeState) => void): () => void {
  const listener = (_e: unknown, state: WindowChromeState): void => cb(state);
  ipcRenderer.on(IPC.windowState, listener);
  return () => ipcRenderer.removeListener(IPC.windowState, listener);
}

function onWindowChromeRequest(
  cb: (request: WindowChromeRequest) => void,
): () => void {
  const listener = (_e: unknown, request: WindowChromeRequest): void =>
    cb(request);
  ipcRenderer.on(IPC.windowChromeRequest, listener);
  return () => ipcRenderer.removeListener(IPC.windowChromeRequest, listener);
}

/**
 * The main process passes the frame mode as a renderer argument so it is
 * available synchronously on boot (before settings IPC resolves), avoiding a
 * layout jump on a frameless window.
 */
const initialWindowChrome: InitialWindowChrome = Object.freeze({
  customTitleBar: process.argv.includes(CUSTOM_TITLEBAR_ARG),
  platform: process.platform,
});

const requestApi = Object.fromEntries(
  (Object.keys(REQUEST_CHANNELS) as RequestMethod[]).map((method) => [
    method,
    (...args: unknown[]) =>
      ipcRenderer.invoke(REQUEST_CHANNELS[method], ...args),
  ]),
) as Record<string, (...args: unknown[]) => Promise<unknown>>;

const api = {
  ...requestApi,
  initialWindowChrome,
  welcomeAction: (payload: WelcomeAction) =>
    ipcRenderer.send(IPC.welcomeAction, payload),
  onMainAction,
  onPluginsChanged,
  onMarketProgress,
  onWindowState,
  onWindowChromeRequest,
  setDirty: (dirty: boolean) => ipcRenderer.send(IPC.setDirty, dirty),
  onQuitRequest,
} as unknown as IpcApi;

contextBridge.exposeInMainWorld("api", api);
