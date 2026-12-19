import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import tailwindcss from "@tailwindcss/vite";
import vue from "@vitejs/plugin-vue";
import { defineConfig, type Plugin } from "vite";

const pkg = JSON.parse(readFileSync(resolve("package.json"), "utf-8")) as {
  version: string;
};

const overlayRoot = resolve("src/renderer/classic-overlay");
const rendererSrc = resolve("src/renderer/src");
const sharedTheme = resolve("src/shared/theme.ts");

/**
 * Build the original (non-liquid-glass) renderer from the same source tree.
 * Only the files changed by the theme live in `classic-overlay/`; everything
 * else is shared with the current renderer, so the classic bundle never
 * depends on prebuilt assets.
 */
const posix = (p: string) => p.replaceAll("\\", "/");
const rendererSrcPosix = posix(rendererSrc);
const sharedThemePosix = posix(sharedTheme);

function classicOverlay(): Plugin {
  return {
    name: "bdg-classic-overlay",
    enforce: "pre",
    load(id) {
      if (id.includes("?")) return null;
      const clean = posix(id);
      let rel: string | undefined;
      if (clean === sharedThemePosix) rel = "shared/theme.ts";
      else if (clean.startsWith(rendererSrcPosix + "/"))
        rel = clean.slice(rendererSrcPosix.length + 1);
      if (!rel) return null;
      const overlayFile = resolve(overlayRoot, ...rel.split("/"));
      if (!existsSync(overlayFile)) return null;
      return readFileSync(overlayFile, "utf-8");
    },
  };
}

export default defineConfig({
  root: resolve("src/renderer"),
  base: "./",
  define: {
    __APP_VERSION__: JSON.stringify(pkg.version),
  },
  resolve: {
    alias: {
      "@renderer": resolve("src/renderer/src"),
      "@shared": resolve("src/shared"),
    },
  },
  plugins: [classicOverlay(), vue(), tailwindcss()],
  build: {
    outDir: resolve("out/renderer"),
    emptyOutDir: false,
    rollupOptions: {
      input: {
        classic: resolve("src/renderer/classic.html"),
      },
    },
  },
});
