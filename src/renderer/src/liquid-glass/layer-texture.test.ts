import { beforeAll, describe, expect, it } from "vitest";

interface EngineStub {
  dpr: number;
  deleted: string[];
  setLayerTexture(name: string, source: unknown): void;
  deleteLayerTexture(name: string): void;
}

interface ComponentCtor {
  new (
    ctx: unknown,
    opts: Record<string, unknown>,
  ): {
    el: HTMLElement;
    destroy(): void;
  };
}

let LiquidButton: ComponentCtor;
let LiquidBottomTabs: ComponentCtor;

beforeAll(async () => {
  (window as unknown as { GlassEngine?: unknown }).GlassEngine = {
    colorControls: () => new Float32Array(16),
    vibrancy: () => new Float32Array(16),
  };
  // @ts-expect-error plain IIFE script attaches window.Physics at import time
  await import("./physics.js");
  // @ts-expect-error plain IIFE script attaches window.Components at import time
  await import("./components.js");
  const C = (
    window as unknown as {
      Components: {
        LiquidButton: ComponentCtor;
        LiquidBottomTabs: ComponentCtor;
      };
    }
  ).Components;
  LiquidButton = C.LiquidButton;
  LiquidBottomTabs = C.LiquidBottomTabs;
});

function makeEngine(): EngineStub {
  const deleted: string[] = [];
  return {
    dpr: 1,
    deleted,
    setLayerTexture() {},
    deleteLayerTexture(name: string) {
      deleted.push(name);
    },
  };
}

function makeCtx(engine: EngineStub, engineTop: EngineStub) {
  const host = document.createElement("div");
  document.body.appendChild(host);
  return { host, engine, engineTop, dpr: 1 } as Record<string, unknown>;
}

describe("component layer texture cleanup", () => {
  it("releases LiquidButton layer textures from both engines on destroy", () => {
    const engine = makeEngine();
    const engineTop = makeEngine();
    const ctx = makeCtx(engine, engineTop);

    const comp = new LiquidButton(ctx, {
      label: "Save",
      height: 32,
      isInteractive: false,
    });
    expect(document.body.contains(comp.el)).toBe(true);

    comp.destroy();

    expect(engine.deleted).toHaveLength(1);
    expect(engineTop.deleted).toEqual(engine.deleted);
    expect(engine.deleted[0]).toMatch(/^btn_label_/);
    expect(document.body.contains(comp.el)).toBe(false);
  });

  it("treats a held LiquidButton as animating so finger-follow frames continue", () => {
    const engine = makeEngine();
    const engineTop = makeEngine();
    const ctx = makeCtx(engine, engineTop);
    const comp = new LiquidButton(ctx, {
      label: "",
      height: 32,
      isInteractive: false,
    }) as unknown as {
      _isDown: boolean;
      isAnimating: boolean;
      destroy(): void;
    };

    expect(comp.isAnimating).toBe(false);
    comp._isDown = true;
    expect(comp.isAnimating).toBe(true);
    comp._isDown = false;
    expect(comp.isAnimating).toBe(false);
    comp.destroy();
  });

  it("releases both normal and big label textures for LiquidBottomTabs", () => {
    const engine = makeEngine();
    const engineTop = makeEngine();
    const ctx = makeCtx(engine, engineTop);

    const comp = new LiquidBottomTabs(ctx, {
      count: 2,
      textOnly: true,
      barH: 44,
      tabs: [{ label: "One" }, { label: "Two" }],
    });

    comp.destroy();

    expect(engine.deleted).toHaveLength(2);
    expect(engineTop.deleted).toEqual(engine.deleted);
    const normal = engine.deleted.find((k) => k.startsWith("tabs_labels_"));
    const big = engine.deleted.find((k) => k.startsWith("tabs_labels_big_"));
    expect(normal).toBeTruthy();
    expect(big).toBeTruthy();
  });
});
