import { createApp } from "vue";
import { createPinia } from "pinia";
import App from "./App.vue";
import { i18n } from "./i18n";
// Bundled UI fonts (OFL). Inter covers Latin/digits, Noto Sans SC the CJK
// slices (unicode-range, so only the needed ones are fetched), JetBrains Mono
// the numeric readouts. Keep these in sync with --bdg-font-sans / -mono and
// with CANVAS_MONO in metrics.ts.
import "@fontsource-variable/inter";
import "@fontsource-variable/noto-sans-sc";
import "@fontsource-variable/jetbrains-mono";
import "./styles/tailwind.css";
import "./styles/index.css";
import "./styles/settings.css";
import "./styles/propCard.css";
import "./theme-boot.js";
import { initEditorRuntime } from "./services/bootstrap";

// Surface uncaught renderer errors in the console so they reach the main-process
// log (see logger.ts) instead of vanishing with a reload/crash.
window.addEventListener("error", (e) => {
  console.error("[renderer] uncaught error", e.error ?? e.message);
});
window.addEventListener("unhandledrejection", (e) => {
  console.error("[renderer] unhandled rejection", e.reason);
});

const app = createApp(App);
app.use(createPinia());
app.use(i18n);
initEditorRuntime();
app.mount("#app");
