<script setup lang="ts">
import { computed } from "vue";
import { barButtons, localeText } from "../plugins/registry";
import { useSettingsStore } from "../stores/settings";
import UiIconButton from "./ui/UiIconButton.vue";

/**
 * Renders plugin-contributed quick-action buttons into the project bar through
 * UiIconButton so they use the exact same liquid-glass / classic pipeline as
 * the built-in quick buttons (WebGL glass, press/rebound, active tint, labels).
 * The icon is plugin-authored inline SVG; text-only plugins pass their title as
 * the label and therefore always show it, even when quick labels are off.
 */

const settings = useSettingsStore();
const showLabels = computed(() => settings.settings.quickBarLabels);

function buttonLabel(b: (typeof barButtons)[number]): string | undefined {
  // Text-only buttons must stay readable even when quick-bar labels are off.
  if (!b.def.icon) return localeText(b.def.title);
  return showLabels.value ? localeText(b.def.title) : undefined;
}

function onClick(b: (typeof barButtons)[number]): void {
  if (b.def.toggle) b.active = !b.active;
  const r = b.def.run(b.active);
  if (r && typeof (r as Promise<void>).then === "function") {
    void (r as Promise<void>).catch((err) => {
      console.error(`[plugin:${b.pluginId}] bar button ${b.def.id} error`, err);
    });
  }
}
</script>

<template>
  <span v-if="barButtons.length" class="quick-divider" />
  <UiIconButton
    v-for="b in barButtons"
    :key="`${b.pluginId}:${b.uid}`"
    :title="localeText(b.def.title)"
    :active="b.active"
    :pressed="b.def.toggle ? b.active : undefined"
    bare
    :label="buttonLabel(b)"
    class="plugin-bar-btn"
    @click="onClick(b)"
  >
    <span v-if="b.def.icon" class="pb-btn-ico" v-html="b.def.icon" />
  </UiIconButton>
</template>

<style scoped>
/* Long plugin labels stay inside the quick row; the title tooltip still
   exposes the full name. */
.plugin-bar-btn :deep(.icon-btn-label) {
  max-width: 160px;
  overflow: hidden;
  text-overflow: ellipsis;
}

.pb-btn-ico {
  display: inline-flex;
  width: 15px;
  height: 15px;
}
.pb-btn-ico :deep(svg) {
  width: 15px;
  height: 15px;
  display: block;
  /* Plugin icons follow the same 1.5px line weight as the built-in set. */
  stroke-width: 1.5;
}
.quick-divider {
  width: 1px;
  height: 16px;
  background: var(--bdg-border);
  margin: 0 var(--bdg-space-micro);
  flex: none;
}
</style>
