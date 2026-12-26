import { afterEach, describe, expect, it, vi } from "vitest";
import {
  buildGlassWallpaper,
  buildGlassWallpaperComposited,
  extractCssUrl,
} from "./runtime";

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  document.documentElement.removeAttribute("style");
  document.documentElement.classList.remove("dark");
});

interface ImageConfig {
  fail?: boolean;
  width: number;
  height: number;
}

interface DrawCall {
  kind: "drawImage" | "fillRect";
  args: unknown[];
  filter: string;
  fillStyle: string;
}

function setupComposite(options: {
  fit?: string;
  repeat?: string;
  blur?: number;
  dim?: number;
  image?: ImageConfig;
}) {
  const root = document.documentElement;
  root.style.setProperty("--bdg-bg", "#102030");
  root.style.setProperty("--bdg-bg-image", 'url("mock://bg")');
  root.style.setProperty("--bdg-bg-size", options.fit ?? "cover");
  root.style.setProperty("--bdg-bg-repeat", options.repeat ?? "no-repeat");
  root.style.setProperty("--bdg-bg-blur", `${options.blur ?? 0}px`);
  root.style.setProperty("--bdg-bg-dim", `${(options.dim ?? 0) / 100}`);

  const calls: DrawCall[] = [];
  const ctx = {
    filter: "none",
    fillStyle: "",
    drawImage: vi.fn((...args: unknown[]) => {
      calls.push({
        kind: "drawImage",
        args,
        filter: ctx.filter,
        fillStyle: ctx.fillStyle,
      });
    }),
    fillRect: vi.fn((...args: unknown[]) => {
      calls.push({
        kind: "fillRect",
        args,
        filter: ctx.filter,
        fillStyle: ctx.fillStyle,
      });
    }),
  };
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(
    ctx as unknown as CanvasRenderingContext2D,
  );
  vi.spyOn(HTMLCanvasElement.prototype, "toDataURL").mockReturnValue(
    "data:image/png;base64,composited",
  );

  const config = options.image ?? { width: 100, height: 100 };
  class MockImage {
    onload: (() => void) | null = null;
    onerror: (() => void) | null = null;
    decoding = "";
    naturalWidth = config.width;
    naturalHeight = config.height;
    width = config.width;
    height = config.height;
    set src(_value: string) {
      queueMicrotask(() => {
        if (config.fail) this.onerror?.();
        else this.onload?.();
      });
    }
  }
  vi.stubGlobal("Image", MockImage);

  return { calls, ctx };
}

function drawCalls(calls: DrawCall[]): DrawCall[] {
  return calls.filter((c) => c.kind === "drawImage");
}

describe("extractCssUrl", () => {
  it("unwraps quoted and unquoted url() values", () => {
    expect(extractCssUrl('url("data:image/png;base64,abc")')).toBe(
      "data:image/png;base64,abc",
    );
    expect(extractCssUrl("url('C:/tmp/bg.png')")).toBe("C:/tmp/bg.png");
    expect(extractCssUrl("url(data:image/png;base64,abc)")).toBe(
      "data:image/png;base64,abc",
    );
    expect(extractCssUrl("none")).toBeNull();
  });
});

describe("buildGlassWallpaper", () => {
  it("follows the active theme background with neutral glass glows", () => {
    document.documentElement.classList.add("dark");
    document.documentElement.style.setProperty("--bdg-bg", "#102030");
    document.documentElement.style.setProperty("--bdg-accent-rgb", "255 0 0");
    const svg = decodeURIComponent(
      buildGlassWallpaper(64, 32).split(",")[1] ?? "",
    );
    expect(svg).toContain('stop-color="#102030"');
    expect(svg).toContain('stop-color="#ffffff"');
    expect(svg).not.toContain('stop-color="#ff0000"');
  });
});

describe("buildGlassWallpaperComposited", () => {
  it("returns the theme fallback when no background image is configured", async () => {
    document.documentElement.style.setProperty("--bdg-bg", "#102030");
    const result = await buildGlassWallpaperComposited(64, 32);
    expect(result).toBe(buildGlassWallpaper(64, 32));
  });

  it("returns the theme fallback when the background image fails to decode", async () => {
    setupComposite({
      image: { fail: true, width: 200, height: 100 },
    });
    const result = await buildGlassWallpaperComposited(100, 100);
    expect(result).toBe(buildGlassWallpaper(100, 100));
  });

  it("applies overscan only once for cover", async () => {
    const { calls } = setupComposite({
      fit: "cover",
      image: { width: 200, height: 100 },
    });
    const result = await buildGlassWallpaperComposited(100, 100);
    expect(result).toBe("data:image/png;base64,composited");
    const draws = drawCalls(calls);
    expect(draws).toHaveLength(1);
    // cover factor = max(100/200, 100/100) = 1; scale = 1 * 1.06.
    const [x, y, dw, dh] = draws[0].args.slice(1) as number[];
    expect(x).toBeCloseTo(-56);
    expect(y).toBeCloseTo(-3);
    expect(dw).toBeCloseTo(212);
    expect(dh).toBeCloseTo(106);
  });

  it("applies overscan only once for contain", async () => {
    const { calls } = setupComposite({
      fit: "contain",
      image: { width: 200, height: 100 },
    });
    await buildGlassWallpaperComposited(100, 100);
    const draws = drawCalls(calls);
    expect(draws).toHaveLength(1);
    // contain factor = min(100/200, 100/100) = 0.5; scale = 0.5 * 1.06.
    const [x, y, dw, dh] = draws[0].args.slice(1) as number[];
    expect(x).toBeCloseTo(-3);
    expect(y).toBeCloseTo(23.5);
    expect(dw).toBeCloseTo(106);
    expect(dh).toBeCloseTo(53);
  });

  it("tiles the repeated background at overscanned size", async () => {
    const { calls } = setupComposite({
      fit: "auto",
      repeat: "repeat",
      image: { width: 50, height: 50 },
    });
    await buildGlassWallpaperComposited(100, 100);
    const draws = drawCalls(calls);
    // 52.8px tiles centered over a 100px canvas -> 3 columns x 3 rows.
    expect(draws).toHaveLength(9);
    for (const draw of draws) {
      const [, , dw, dh] = draw.args.slice(1) as number[];
      expect(dw).toBeCloseTo(53);
      expect(dh).toBeCloseTo(53);
    }
    const xs = new Set(
      draws.map((d) => Number((d.args[1] as number).toFixed(2))),
    );
    expect([...xs].sort((a, b) => a - b)).toEqual([-29.5, 23.5, 76.5]);
  });

  it("applies blur while drawing and dims after with the theme background", async () => {
    const { calls, ctx } = setupComposite({
      fit: "cover",
      blur: 8,
      dim: 50,
      image: { width: 100, height: 100 },
    });
    await buildGlassWallpaperComposited(100, 100);
    const draws = drawCalls(calls);
    expect(draws).toHaveLength(1);
    expect(draws[0].filter).toBe("blur(8px)");
    expect(ctx.filter).toBe("none");
    const fills = calls.filter((c) => c.kind === "fillRect");
    expect(fills).toHaveLength(2);
    expect(fills[0].fillStyle).toBe("#102030");
    expect(fills[1].fillStyle).toBe("rgba(16, 32, 48, 0.5)");
    expect(fills[1].filter).toBe("none");
    expect(fills[1].args).toEqual([0, 0, 100, 100]);
  });
});
