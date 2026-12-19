import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import tailwindcss from "@tailwindcss/vite";
import vue from "@vitejs/plugin-vue";
import { defineConfig } from "vite";
import { classicOverlay } from "./scripts/classic-overlay-plugin";

const pkg = JSON.parse(readFileSync(resolve("package.json"), "utf-8")) as {
  version: string;
};

/**
 * Build the original (non-liquid-glass) renderer from the same source tree.
 * Only the files changed by the theme live in `classic-overlay/`; everything
 * else is shared with the current renderer, so the classic bundle never
 * depends on prebuilt assets.
 */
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
