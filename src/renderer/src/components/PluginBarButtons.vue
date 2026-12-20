<script setup lang="ts">
import { computed } from "vue";
import { barButtons, localeText } from "../plugins/registry";
import { useSettingsStore } from "../stores/settings";
import { isGlassTheme } from "../theme-mode";

/**
 * Renders plugin-contributed quick-action buttons into the project bar. Kept
 * visually consistent with UiIconButton; the icon is plugin-authored inline SVG.
 */

const settings = useSettingsStore();
const showLabels = computed(() => settings.settings.quickBarLabels);
const isGlass = isGlassTheme();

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
  <!-- bare 工具栏 item：进 .pb-quick 的 .lg-toolbar 玻璃组，玻璃由组提供 -->
  <button
    v-for="b in barButtons"
    :key="`${b.pluginId}:${b.uid}`"
    type="button"
    :class="[
      isGlass ? 'icon-btn lg-toolbar-item bare-icon' : 'icon-btn',
      {
        on: b.active,
        'has-text': !b.def.icon,
        'has-label': !!b.def.icon && showLabels,
      },
    ]"
    :title="localeText(b.def.title)"
    :aria-label="localeText(b.def.title)"
    :aria-pressed="b.def.toggle ? b.active : undefined"
    @click="onClick(b)"
  >
    <span v-if="b.def.icon" class="pb-btn-ico" v-html="b.def.icon" />
    <span v-else class="pb-btn-txt">{{ localeText(b.def.title) }}</span>
    <span v-if="b.def.icon && showLabels" class="pb-btn-txt pb-btn-lbl">{{
      localeText(b.def.title)
    }}</span>
  </button>
</template>

<style scoped>
.icon-btn {
  width: var(--bdg-ctl-md);
  height: var(--bdg-ctl-md);
  border-radius: var(--bdg-radius, 8px);
  border: none;
  background: rgb(var(--bdg-neutral) / 0.08);
  color: var(--bdg-text-dim);
  cursor: pointer;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  padding: 0;
  font-family: inherit;
  transition:
    background-color 0.12s ease,
    color 0.12s ease;
}
.icon-btn:hover {
  background: rgb(var(--bdg-neutral) / 0.16);
  color: var(--bdg-text);
}
/* Engaged state: accent tint fill only — no outline, no glow. */
.icon-btn.on {
  color: var(--bdg-accent);
  background: rgb(var(--bdg-accent-rgb) / 0.16);
}
.icon-btn.on:hover {
  background: rgb(var(--bdg-accent-rgb) / 0.22);
  color: var(--bdg-accent);
}
/* Text-only plugin buttons grow with their label instead of overflowing the
   fixed-width icon square. */
.icon-btn.has-text {
  width: auto;
  min-width: var(--bdg-ctl-md);
  padding: 0 var(--bdg-space-tight);
}
/* Icon buttons with a visible label grow and keep icon + text on one line. */
.icon-btn.has-label {
  width: auto;
  min-width: var(--bdg-ctl-md);
  padding: 0 var(--bdg-space-tight);
  gap: var(--bdg-space-micro);
}

/* Glass skin: toolbar item inside the group pill; its own surface is transparent. */
html[data-bdg-theme="glass"] .icon-btn {
  width: auto;
  min-width: 36px;
  height: 28px;
  border-radius: 14px;
  background: transparent;
  padding: 0 6px;
  gap: 4px;
}
html[data-bdg-theme="glass"] .icon-btn:hover {
  background: transparent;
  color: var(--bdg-text);
}
html[data-bdg-theme="glass"] .icon-btn.on,
html[data-bdg-theme="glass"] .icon-btn.on:hover {
  color: var(--bdg-accent);
  background: transparent;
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
.pb-btn-txt {
  font-size: var(--bdg-fs-11);
  white-space: nowrap;
}
.quick-divider {
  width: 1px;
  height: 16px;
  background: var(--bdg-border);
  margin: 0 var(--bdg-space-micro);
  flex: none;
}
</style>
