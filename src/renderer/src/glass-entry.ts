import { h } from "vue";
import { mountApp } from "./main";
import GlassFilterDefs from "./liquid-glass/GlassFilterDefs.vue";
import LiquidGlassLayer from "./liquid-glass/LiquidGlassLayer.vue";
import "./styles/liquid-glass-theme.css";

mountApp({
  "glass-layer": () => [h(GlassFilterDefs), h(LiquidGlassLayer)],
});
