/**
 * Host-element binding for plugin-provided mount functions.
 *
 * Vue calls function refs on every component update, not only when the ref
 * identity changes (`setRef` invokes function refs unconditionally). A ref that
 * calls `mount()` directly therefore re-runs the plugin's mount on every
 * render — e.g. once per pointermove while a panel is dragged — which clears
 * whatever the user had typed into the panel. Remembering the last element per
 * key makes binding idempotent, so mount runs once per real mount.
 */

/** Mount function a plugin supplies for a host element. */
export type HostMount = (el: HTMLElement) => void | (() => void);

export interface MountBinder {
  /** Bind an element (or null when it unmounts) for a key. Render-safe. */
  bind: (key: string, el: HTMLElement | null) => void;
  /** Unmount every key still bound; call from the host's unmount hook. */
  dispose: () => void;
}

/**
 * @param mountFor resolves the plugin mount function for a key, or null when
 *   the contribution disappeared.
 * @param label used in error logs, e.g. "panel" / "timeline overlay".
 */
export function createMountBinder(
  mountFor: (key: string) => HostMount | null,
  label = "plugin",
): MountBinder {
  /** Last element handed to `mount` per key. */
  const elements = new Map<string, HTMLElement>();
  const cleanups = new Map<string, () => void>();

  function unmount(key: string): void {
    elements.delete(key);
    const cleanup = cleanups.get(key);
    if (!cleanup) return;
    cleanups.delete(key);
    try {
      cleanup();
    } catch (err) {
      console.error(`[plugins] ${label} unmount failed ${key}`, err);
    }
  }

  function bind(key: string, el: HTMLElement | null): void {
    if (!el) {
      unmount(key);
      return;
    }
    // Re-renders pass the same element again; skip the re-mount that would
    // otherwise wipe plugin-owned DOM (and leak its event subscriptions).
    if (elements.get(key) === el) return;
    unmount(key);
    const mount = mountFor(key);
    if (!mount) return;
    // Mark before mounting: a throwing mount must not be retried on every
    // render, which would spam the console and append partial DOM repeatedly.
    elements.set(key, el);
    try {
      const ret = mount(el);
      if (typeof ret === "function") cleanups.set(key, ret);
    } catch (err) {
      console.error(`[plugins] ${label} mount failed ${key}`, err);
    }
  }

  function dispose(): void {
    for (const key of [...elements.keys()]) unmount(key);
  }

  return { bind, dispose };
}
