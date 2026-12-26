import { computed, onBeforeUnmount, onMounted, ref } from "vue";
import type { WindowChromeState, WindowControlAction } from "@shared/ipc";

/**
 * Reactive window frame state for the merged title bar (TopBar).
 * `customTitleBar` / `platform` are fixed for the window's lifetime and are
 * exposed synchronously by the preload; frame changes arrive as IPC pushes.
 */
export function useWindowChrome() {
  const initial = window.api.initialWindowChrome;
  const hasCustomTitleBar = initial?.customTitleBar === true;
  const isMac = initial?.platform === "darwin";
  const chrome = ref<WindowChromeState>({
    maximized: false,
    fullscreen: false,
    focused: true,
  });
  const isRestore = computed(
    () => chrome.value.maximized || chrome.value.fullscreen,
  );

  let stopWindowState: (() => void) | null = null;

  onMounted(() => {
    stopWindowState = window.api.onWindowState((state) => {
      chrome.value = state;
    });
    void window.api
      .getWindowState()
      .then((state) => {
        chrome.value = state;
      })
      .catch(() => {
        /* keep defaults until the next event */
      });
  });

  onBeforeUnmount(() => {
    stopWindowState?.();
    stopWindowState = null;
  });

  function control(action: WindowControlAction): void {
    void window.api
      .windowControl(action)
      .then((state) => {
        chrome.value = state;
      })
      .catch(() => {
        /* the main process will push the authoritative state */
      });
  }

  return {
    chrome,
    control,
    hasCustomTitleBar,
    isMac,
    isRestore,
  };
}
