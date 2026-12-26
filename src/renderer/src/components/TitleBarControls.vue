<script setup lang="ts">
import { useI18n } from "vue-i18n";
import { Copy, Minus, Square, X } from "@lucide/vue";
import type { WindowControlAction } from "@shared/ipc";

/**
 * App-drawn window controls for the merged title bar (Windows / Linux).
 * macOS keeps the native traffic lights and does not render this component.
 * Tab order matches native caption buttons (not reachable by Tab).
 */
defineProps<{
  restore: boolean;
  dimmed?: boolean;
}>();

const emit = defineEmits<{
  control: [action: WindowControlAction];
}>();

const { t } = useI18n();
</script>

<template>
  <div class="titlebar-controls" :class="{ 'is-blurred': dimmed }">
    <button
      type="button"
      class="titlebar-btn"
      tabindex="-1"
      :aria-label="t('titleBar.minimize')"
      @click="emit('control', 'minimize')"
    >
      <Minus :size="14" aria-hidden="true" />
    </button>
    <button
      type="button"
      class="titlebar-btn"
      tabindex="-1"
      :aria-label="restore ? t('titleBar.restore') : t('titleBar.maximize')"
      @click="emit('control', 'toggleMaximize')"
    >
      <Copy v-if="restore" :size="14" aria-hidden="true" />
      <Square v-else :size="14" aria-hidden="true" />
    </button>
    <button
      type="button"
      class="titlebar-btn close"
      tabindex="-1"
      :aria-label="t('titleBar.close')"
      @click="emit('control', 'close')"
    >
      <X :size="14" aria-hidden="true" />
    </button>
  </div>
</template>

<style scoped>
/* Caption buttons are flush with the top-right corner and fill the bar height,
   matching the native Windows frame (46px wide, full-height hover cells). */
.titlebar-controls {
  display: flex;
  align-items: stretch;
  flex: none;
  height: 100%;
  margin-left: 6px;
  -webkit-app-region: no-drag;
}

.titlebar-btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 46px;
  height: 100%;
  padding: 0;
  border: 0;
  border-radius: 0;
  background: transparent;
  color: var(--bdg-text-dim);
  font-family: inherit;
  cursor: default;
  transition:
    background-color 120ms ease,
    color 120ms ease;
}

.titlebar-btn:hover {
  background: rgb(var(--bdg-neutral) / 0.14);
  color: var(--bdg-text);
}

.titlebar-btn:active {
  background: rgb(var(--bdg-neutral) / 0.22);
}

.titlebar-btn:focus-visible {
  outline: 2px solid var(--bdg-accent);
  outline-offset: -2px;
}

.titlebar-btn.close:hover {
  background: var(--bdg-window-close-hover);
  color: var(--bdg-window-close-fg);
}

.titlebar-btn.close:active {
  background: var(--bdg-window-close-active);
  color: var(--bdg-window-close-fg);
}

.titlebar-controls.is-blurred .titlebar-btn {
  color: var(--bdg-text-faint);
}

/* Glass theme: keep the native rectangular hit cells, only tune the hover wash
   so it matches the translucent pills on the rest of the bar. */
:where(html[data-bdg-theme="glass"]) .titlebar-btn:hover:not(.close) {
  background: rgb(var(--bdg-neutral) / 0.18);
  color: var(--bdg-text);
}

.titlebar-btn :deep(svg) {
  pointer-events: none;
}
</style>
