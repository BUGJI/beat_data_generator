/** Type declarations for the plain-JS Glisse menu morph helpers. */

/** 2D push/tilt/squash pose shared by GlisseMenu's close rebound and the glass engine. */
export interface MorphPose {
  tx: number;
  ty: number;
  rot: number;
  sx: number;
  sy: number;
}

export interface MorphSpring {
  paint(): void;
  set(target: number, immediate?: boolean, vel?: number): void;
  tune(stiffness: number, damping: number): void;
  stop(): void;
}

export function spring(
  value: number,
  stiffness: number,
  damping: number,
  paint: (value: number) => void,
): MorphSpring;

export const Ki: number;
export const qi: number;
export const Ji: (e: number) => number;
export const Yi: number[];
export const Xi: number[];
export const J: number[];
export const Zi: number;
export const Qi: (e: number[], t: number) => number;

export function overflowsAbove(
  anchor: HTMLElement,
  menuHeight: number,
): boolean;

export interface MorphFrame {
  u: boolean;
  l: number;
  btnify: number;
  morphing: boolean;
  surface: {
    width: string;
    height: string;
    transform: string;
    borderRadius: string;
    landed: string;
    opacity: string;
  };
  ghost: {
    opacity: string;
    width: string;
    height: string;
    transform: string;
    innerScale: string;
    innerTop: string;
  };
  button: { opacity: string };
  glyph: { opacity: string; transform: string; filter: string };
  content: {
    opacity: string;
    transform: string;
    filter: string;
    clipPath: string;
  };
}

export function morphFrame(a: number, ctx: Record<string, unknown>): MorphFrame;
