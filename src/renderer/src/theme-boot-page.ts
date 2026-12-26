import {
  detectWebGL2,
  readStoredThemeMode,
  resolveBootMode,
  writeStoredThemeMode,
} from "./theme-boot-core";

// Dev server runs the current (glass) source only; production build ships a
// classic renderer bundle generated from the upstream source overlay.
// Without WebGL2 the dark glass chrome would be unusable, so fall back to the
// source-built classic renderer and remember the usable mode.
const requested = readStoredThemeMode();
const webgl2 = requested === "glass" ? detectWebGL2() : true;
const mode = resolveBootMode(requested, { dev: import.meta.env.DEV, webgl2 });
if (mode !== requested) writeStoredThemeMode(mode);
location.replace(mode === "classic" ? "./classic.html" : "./glass.html");
