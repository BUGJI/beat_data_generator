import type { Directive } from "vue";
import { spring } from "./menu-morph";

/**
 * Add-on press/drag deformation for the glass top-bar menu buttons.
 * It mirrors LiquidButton's InteractiveHighlight spring and bounded drag
 * formula while leaving GlisseMenu's morph / close-rebound animation and the
 * native CSS glass material untouched.
 */
const STIFFNESS = 300;
const DAMPING = 18;
const TOUCH_SLOP = 8;
const SETTLE = 0.002;

interface SpringLike {
  set(target: number, immediate?: boolean, vel?: number): void;
  stop(): void;
}

function reducedMotion(): boolean {
  return (
    typeof matchMedia === "function" &&
    matchMedia("(prefers-reduced-motion: reduce)").matches
  );
}

/** Engine `_offsetTan` + LiquidButton press/drag transform, bounded by size. */
export function menuButtonDeformTransform(
  width: number,
  height: number,
  press: number,
  rawDx: number,
  rawDy: number,
): string {
  const w = Math.max(1, width);
  const h = Math.max(1, height);
  const maxOffset = Math.min(w, h);
  // Same soft saturation as LiquidButton._offsetTan: large raw drags stay a
  // bounded fraction of the control instead of carrying the button away.
  const ox = maxOffset * Math.tanh((0.05 * rawDx) / maxOffset);
  const oy = maxOffset * Math.tanh((0.05 * rawDy) / maxOffset);
  const scaleBase = 1 + (4 / h) * press;
  const maxDragScale = 4 / h;
  const maxDim = Math.max(w, h);
  // LiquidButton computes directional stretch from the raw pointer offset
  // (not the tanh-bounded translation), which is what makes a drag visibly
  // pull/stretch the capsule.
  const angle = Math.atan2(rawDy, rawDx);
  const sw = Math.min(w / h, 1);
  const sh = Math.min(h / w, 1);
  const sx =
    scaleBase +
    maxDragScale * Math.abs((Math.cos(angle) * rawDx) / maxDim) * sw;
  const sy =
    scaleBase +
    maxDragScale * Math.abs((Math.sin(angle) * rawDy) / maxDim) * sh;
  return `translate(${ox.toFixed(2)}px, ${oy.toFixed(2)}px) scale(${sx.toFixed(4)}, ${sy.toFixed(4)})`;
}

export function attachMenuButtonDeform(el: HTMLElement): () => void {
  if (reducedMotion()) return () => {};

  const ac = new AbortController();
  const opts = { signal: ac.signal };
  let active = false;
  let pointerId = -1;
  let startX = 0;
  let startY = 0;
  let touchStartX = 0;
  let touchStartY = 0;
  let width = 0;
  let height = 0;
  let pressValue = 0;
  let rawX = 0;
  let rawY = 0;
  let dragging = false;
  let suppressClick = false;
  let suppressTimer = 0;
  let transitionTimer = 0;

  let pressSpring: SpringLike;
  let xSpring: SpringLike;
  let ySpring: SpringLike;

  const paint = (): void => {
    el.style.transform = menuButtonDeformTransform(
      width,
      height,
      pressValue,
      rawX,
      rawY,
    );
    // InteractiveHighlight.touch: additive white base + radial glow at the
    // clamped pointer position, rendered by the ::before overlay on the button.
    const tx = Math.min(width, Math.max(0, touchStartX + rawX));
    const ty = Math.min(height, Math.max(0, touchStartY + rawY));
    const p = Math.max(0, pressValue);
    el.style.setProperty("--mb-glow-x", `${tx.toFixed(1)}px`);
    el.style.setProperty("--mb-glow-y", `${ty.toFixed(1)}px`);
    el.style.setProperty("--mb-glow-a", (0.15 * p).toFixed(4));
    el.style.setProperty("--mb-base-a", (0.08 * p).toFixed(4));
  };

  const clearGlowVars = (): void => {
    el.style.removeProperty("--mb-glow-x");
    el.style.removeProperty("--mb-glow-y");
    el.style.removeProperty("--mb-glow-a");
    el.style.removeProperty("--mb-base-a");
    el.style.removeProperty("--mb-glow-r");
  };

  const settleOrFinish = (): void => {
    if (active) return;
    if (
      Math.abs(pressValue) > SETTLE ||
      Math.abs(rawX) > 0.05 ||
      Math.abs(rawY) > 0.05
    )
      return;
    pressSpring.stop();
    xSpring.stop();
    ySpring.stop();
    el.style.transform = "";
    el.style.removeProperty("transition");
    clearGlowVars();
  };

  pressSpring = spring(0, STIFFNESS, DAMPING, (v) => {
    pressValue = v;
    paint();
    settleOrFinish();
  });
  xSpring = spring(0, STIFFNESS, DAMPING, (v) => {
    rawX = v;
    paint();
    settleOrFinish();
  });
  ySpring = spring(0, STIFFNESS, DAMPING, (v) => {
    rawY = v;
    paint();
    settleOrFinish();
  });

  const restoreTransition = (): void => {
    if (transitionTimer) clearTimeout(transitionTimer);
    transitionTimer = window.setTimeout(() => {
      transitionTimer = 0;
      if (!active) el.style.removeProperty("transition");
    }, 0);
  };

  const clearImmediate = (): void => {
    active = false;
    pointerId = -1;
    pressSpring.stop();
    xSpring.stop();
    ySpring.stop();
    pressValue = 0;
    rawX = 0;
    rawY = 0;
    el.style.transition = "none";
    el.style.transform = "";
    clearGlowVars();
    restoreTransition();
  };

  /** Skip while GlisseMenu/reka owns the trigger or its close rebound runs. */
  const blocked = (): boolean =>
    el.dataset.state === "open" ||
    el.style.opacity === "0" ||
    !!el.style.filter;

  const onDown = (e: PointerEvent): void => {
    if (e.button !== 0 || !e.isPrimary || active) return;
    if (transitionTimer) {
      clearTimeout(transitionTimer);
      transitionTimer = 0;
    }
    if (suppressClick || blocked()) return;
    // A fresh press during our own residual return spring starts from a clean
    // layout box so pointer-local glow coordinates and sizing stay correct.
    pressSpring.stop();
    xSpring.stop();
    ySpring.stop();
    pressValue = 0;
    rawX = 0;
    rawY = 0;
    el.style.transform = "";
    const rect = el.getBoundingClientRect();
    active = true;
    pointerId = e.pointerId;
    startX = e.clientX;
    startY = e.clientY;
    width = rect.width;
    height = rect.height;
    touchStartX = Math.min(width, Math.max(0, e.clientX - rect.left));
    touchStartY = Math.min(height, Math.max(0, e.clientY - rect.top));
    dragging = false;
    el.style.transition = "none";
    el.style.setProperty(
      "--mb-glow-r",
      `${(Math.min(width, height) * 1.5).toFixed(1)}px`,
    );
    paint();
    pressSpring.set(1);
  };

  const onMove = (e: PointerEvent): void => {
    if (!active || e.pointerId !== pointerId) return;
    rawX = e.clientX - startX;
    rawY = e.clientY - startY;
    if (!dragging && Math.hypot(rawX, rawY) >= TOUCH_SLOP) dragging = true;
    // Pointer drag snaps immediately like InteractiveHighlight.move().
    xSpring.set(rawX, true);
    ySpring.set(rawY, true);
  };

  const onEnd = (e: PointerEvent): void => {
    if (!active || e.pointerId !== pointerId) return;
    const cancelled = e.type === "pointercancel";
    const inside =
      !cancelled &&
      e.type === "pointerup" &&
      e.target instanceof Node &&
      el.contains(e.target);
    if (inside && !dragging) {
      // Normal click: remove transform before GlisseMenu's startOpen rAF
      // measures the trigger; the original morph animation runs unchanged.
      clearImmediate();
      return;
    }
    if (inside && dragging) {
      // Like LiquidButton: dragging across the slop does not count as a click.
      suppressClick = true;
      if (suppressTimer) clearTimeout(suppressTimer);
      suppressTimer = window.setTimeout(() => {
        suppressTimer = 0;
        suppressClick = false;
      }, 150);
    }
    active = false;
    pointerId = -1;
    pressSpring.set(0);
    xSpring.set(0);
    ySpring.set(0);
  };

  const onCancel = (): void => {
    if (!active) return;
    active = false;
    pointerId = -1;
    pressSpring.set(0);
    xSpring.set(0);
    ySpring.set(0);
  };

  const onClickCapture = (e: MouseEvent): void => {
    if (!suppressClick) return;
    suppressClick = false;
    if (suppressTimer) {
      clearTimeout(suppressTimer);
      suppressTimer = 0;
    }
    if (e.target instanceof Node && el.contains(e.target)) {
      e.preventDefault();
      e.stopImmediatePropagation();
    }
  };

  el.addEventListener("pointerdown", onDown, opts);
  window.addEventListener("pointermove", onMove, opts);
  window.addEventListener("pointerup", onEnd, opts);
  window.addEventListener("pointercancel", onEnd, opts);
  window.addEventListener("blur", onCancel, opts);
  window.addEventListener("click", onClickCapture, { ...opts, capture: true });

  return () => {
    ac.abort();
    if (suppressTimer) clearTimeout(suppressTimer);
    if (transitionTimer) clearTimeout(transitionTimer);
    pressSpring.stop();
    xSpring.stop();
    ySpring.stop();
    el.style.removeProperty("transition");
    el.style.removeProperty("transform");
    clearGlowVars();
  };
}

const cleanups = new WeakMap<HTMLElement, () => void>();

export const vMenuDeform: Directive<HTMLElement> = {
  mounted(el) {
    if (document.documentElement.getAttribute("data-bdg-theme") !== "glass")
      return;
    cleanups.set(el, attachMenuButtonDeform(el));
  },
  beforeUnmount(el) {
    cleanups.get(el)?.();
    cleanups.delete(el);
  },
};
