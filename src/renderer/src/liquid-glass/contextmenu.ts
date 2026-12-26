/**
 * The glass engine draws a clone that owns pointer input, so right-click menu
 * events never reach the hidden native trigger. Re-dispatch `contextmenu` on
 * the native element (preserving coordinates + modifiers) and mirror any
 * preventDefault() back onto the clone's event.
 */
export function forwardContextMenu(
  source: HTMLElement,
  native: HTMLElement,
): void {
  source.addEventListener("contextmenu", (e: MouseEvent) => {
    const forwarded = new MouseEvent("contextmenu", {
      bubbles: true,
      cancelable: true,
      composed: true,
      view: window,
      clientX: e.clientX,
      clientY: e.clientY,
      screenX: e.screenX,
      screenY: e.screenY,
      button: 2,
      buttons: e.buttons,
      ctrlKey: e.ctrlKey,
      shiftKey: e.shiftKey,
      altKey: e.altKey,
      metaKey: e.metaKey,
      relatedTarget: e.relatedTarget,
    });
    const notCancelled = native.dispatchEvent(forwarded);
    if (!notCancelled || forwarded.defaultPrevented) e.preventDefault();
  });
}
