import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import tailwindcss from "@tailwindcss/vite";
import vue from "@vitejs/plugin-vue";
import { defineConfig } from "vite";

const pkg = JSON.parse(readFileSync(resolve("package.json"), "utf-8")) as {
  version: string;
};

/**
 * Build the original (non-liquid-glass) renderer from the shared source tree.
 * Components branch on the runtime theme mode where their DOM or skin differs,
 * and glass-only CSS/WebGL pieces are loaded by the glass entry only, so the
 * classic bundle never depends on prebuilt or duplicated sources.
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
  plugins: [vue(), tailwindcss()],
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
