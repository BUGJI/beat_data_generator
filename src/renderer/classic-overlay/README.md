# classic-overlay

This folder is the **snapshot of the original (non liquid-glass) renderer**
used to build the classic variant. `vite.classic.config.ts` serves a file from
here whenever it exists, overriding the same path under `src/renderer/src`
(or `src/shared/theme.ts` for `shared/theme.ts`).

The current snapshot was copied from `main` at commit `816c8b9` (v0.3.19)
when the liquid-glass theme was merged, so the classic bundle is generated
from source rather than a prebuilt renderer package.

## Maintenance

- Any behaviour bugfix or feature that should also work in the classic theme
  must be applied to the matching file here as well as under `src/renderer/src`.
  Changes under `src/renderer/src` do not automatically reach the classic
  bundle for overridden files.
- Keep files in this folder full, buildable sources. Do not place build output,
  screenshots or generated bundles here.
- `npm run build` runs `electron-vite build` and then the classic Vite build;
  run it (or `npm run dist:win` / `dist:linux`) to verify both variants.

## Files

The overlay currently mirrors the 36 renderer/shared files that the liquid
glass theme modified. Non-overridden modules (stores, services, engine,
schemas outside this snapshot, etc.) are shared from the live source tree.
