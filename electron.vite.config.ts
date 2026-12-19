import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { defineConfig, externalizeDepsPlugin } from "electron-vite";
import vue from "@vitejs/plugin-vue";
import tailwindcss from "@tailwindcss/vite";
import { visualizer } from "rollup-plugin-visualizer";
import { classicOverlayDev } from "./scripts/classic-overlay-plugin";

const pkg = JSON.parse(readFileSync(resolve("package.json"), "utf-8")) as {
  version: string;
};

const analyze = process.env.ANALYZE === "1";

export default defineConfig({
  main: {
    plugins: [externalizeDepsPlugin()],
  },
  preload: {
    plugins: [externalizeDepsPlugin()],
  },
  renderer: {
    define: {
      __APP_VERSION__: JSON.stringify(pkg.version),
    },
    resolve: {
      alias: {
        "@renderer": resolve("src/renderer/src"),
        "@shared": resolve("src/shared"),
      },
    },
    build: {
      rollupOptions: {
        input: {
          index: resolve("src/renderer/index.html"),
          glass: resolve("src/renderer/glass.html"),
          welcome: resolve("src/renderer/welcome.html"),
        },
        plugins: analyze
          ? [
              visualizer({
                filename: resolve("out/renderer/stats.html"),
                gzipSize: true,
                brotliSize: true,
                template: "treemap",
              }),
            ]
          : [],
      },
    },
    plugins: [classicOverlayDev(), vue(), tailwindcss()],
  },
});
