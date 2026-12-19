import { existsSync, readFileSync } from "node:fs";
import { relative, resolve } from "node:path";
import type { Plugin } from "vite";

const posix = (p: string) => p.replaceAll("\\", "/");
const rootDir = resolve(".");
const overlayRoot = resolve("src/renderer/classic-overlay");
const rendererSrc = resolve("src/renderer/src");
const sharedTheme = resolve("src/shared/theme.ts");
const rendererSrcPosix = posix(rendererSrc);
const sharedThemePosix = posix(sharedTheme);

function isClassicScope(cleanId: string): boolean {
  const clean = posix(cleanId);
  return (
    clean === sharedThemePosix || clean.startsWith(`${rendererSrcPosix}/`)
  );
}

function overlayFileFor(cleanId: string): string | null {
  const clean = posix(cleanId);
  let rel: string | undefined;
  if (clean === sharedThemePosix) {
    rel = "shared/theme.ts";
  } else if (clean.startsWith(`${rendererSrcPosix}/`)) {
    rel = clean.slice(rendererSrcPosix.length + 1);
  }
  if (!rel) return null;
  return resolve(overlayRoot, ...rel.split("/"));
}

/**
 * Production build of the classic renderer: swap in the overlay snapshot for
 * every source file that has a counterpart under `src/renderer/classic-overlay`.
 */
export function classicOverlay(): Plugin {
  return {
    name: "bdg-classic-overlay",
    enforce: "pre",
    load(id) {
      if (id.includes("?")) return null;
      const overlayFile = overlayFileFor(id);
      if (!overlayFile || !existsSync(overlayFile)) return null;
      return readFileSync(overlayFile, "utf-8");
    },
  };
}

const VIRTUAL_DIR = ".bdg-classic";

/**
 * Dev-server variant of the classic overlay. The dev server serves both
 * `glass.html` and `classic.html` from one module graph, so the classic entry
 * and everything it imports are loaded through a parallel `.bdg-classic/`
 * module path. That keeps Vue SFC descriptors/caches separate from the glass
 * variant while still letting overlay files reuse non-overridden source
 * modules.
 *
 * CSS is served from real files (overlay file when one exists) because the
 * Tailwind plugin resolves CSS imports on disk and does not go through Vite's
 * module resolver.
 */
export function classicOverlayDev(): Plugin {
  let viteRoot = rootDir;

  const virtualRoot = () => resolve(viteRoot, VIRTUAL_DIR);
  const virtualRootPosix = () => posix(virtualRoot());
  const isVirtual = (id: string) =>
    posix(id).startsWith(`${virtualRootPosix()}/`);
  const toVirtual = (cleanId: string) =>
    resolve(virtualRoot(), relative(rootDir, cleanId));
  const fromVirtual = (id: string) =>
    resolve(rootDir, relative(virtualRoot(), id));

  return {
    name: "bdg-classic-overlay-dev",
    enforce: "pre",
    apply: "serve",
    configResolved(config) {
      viteRoot = config.root;
    },
    transformIndexHtml(html, ctx) {
      const path = (ctx.path || "").split("?")[0];
      const file = ctx.filename ? posix(ctx.filename) : "";
      if (
        path !== "/classic.html" &&
        !file.endsWith("/src/renderer/classic.html")
      )
        return html;
      return html.replace(
        /(["'])\/src\/classic-entry\.ts\1/,
        `$1/${VIRTUAL_DIR}/src/renderer/src/classic-entry.ts$1`,
      );
    },
    async resolveId(source, importer) {
      // Entry URL from classic.html or an already-resolved virtual module URL.
      const [sourcePath] = source.split("?");
      if (sourcePath.startsWith("/") && !sourcePath.startsWith("/@")) {
        const candidate = resolve(viteRoot, sourcePath.slice(1));
        if (isVirtual(candidate)) return candidate;
      }
      if (!importer) return null;
      const [cleanImporter] = importer.split("?");
      if (!isVirtual(cleanImporter)) return null;
      if (source.startsWith("\0")) return null;

      const logicalImporter = fromVirtual(cleanImporter);
      const resolved = await this.resolve(source, logicalImporter, {
        skipSelf: true,
      });
      if (!resolved || resolved.external) return null;
      const id = resolved.id;
      if (id.startsWith("\0") || id.startsWith("/@id/")) return resolved;
      if (id.includes("?")) return resolved;
      if (!isClassicScope(id)) return resolved;
      // Let Tailwind / CSS tooling resolve stylesheets on disk.
      if (id.endsWith(".css")) {
        const overlayFile = overlayFileFor(id);
        if (overlayFile && existsSync(overlayFile)) {
          return { ...resolved, id: overlayFile };
        }
        return resolved;
      }
      return { ...resolved, id: toVirtual(id) };
    },
    load(id) {
      const [clean, query] = id.split("?");
      if (!clean || !isVirtual(clean)) return null;
      if (query && /(^|&)vue(&|=|$)/.test(query)) return null;
      const realFile = fromVirtual(clean);
      const overlayFile = overlayFileFor(realFile);
      if (overlayFile && existsSync(overlayFile)) {
        this.addWatchFile(overlayFile);
        return readFileSync(overlayFile, "utf-8");
      }
      if (existsSync(realFile)) {
        this.addWatchFile(realFile);
        return readFileSync(realFile, "utf-8");
      }
      return null;
    },
  };
}
