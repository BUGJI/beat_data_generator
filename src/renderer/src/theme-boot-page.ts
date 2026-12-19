function hasWebGL2(): boolean {
  try {
    const canvas = document.createElement("canvas");
    const gl = canvas.getContext("webgl2");
    if (!gl) return false;
    gl.getExtension("WEBGL_lose_context")?.loseContext();
    return true;
  } catch {
    return false;
  }
}

const requested =
  localStorage.getItem("bdg.theme.mode") === "classic" ? "classic" : "glass";
// Dev server runs the current (glass) source only; production build ships a
// classic renderer bundle generated from the upstream source overlay.
// Without WebGL2 the dark glass chrome would be unusable, so fall back to the
// source-built classic renderer and remember the usable mode.
let mode = requested;
if (!import.meta.env.DEV && requested === "glass" && !hasWebGL2()) {
  mode = "classic";
  try {
    localStorage.setItem("bdg.theme.mode", "classic");
  } catch {
    /* storage may be unavailable; the redirect still applies for this launch */
  }
}
location.replace(mode === "classic" ? "./classic.html" : "./glass.html");
