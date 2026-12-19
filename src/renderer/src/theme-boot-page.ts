const requested =
  localStorage.getItem("bdg.theme.mode") === "classic" ? "classic" : "glass";
// Dev server runs the current (glass) source only; production build ships a
// classic renderer bundle generated from the upstream source overlay.
const mode = import.meta.env.DEV ? "glass" : requested;
location.replace(mode === "classic" ? "./classic.html" : "./glass.html");
