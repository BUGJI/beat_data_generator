<script setup lang="ts">
import { computed } from "vue";
import { barButtons, localeText } from "../plugins/registry";
import { useSettingsStore } from "../stores/settings";

/**
 * Renders plugin-contributed quick-action buttons into the project bar. Kept
 * visually consistent with UiIconButton; the icon is plugin-authored inline SVG.
 */

const settings = useSettingsStore();
const showLabels = computed(() => settings.settings.quickBarLabels);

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
    class="icon-btn lg-toolbar-item bare-icon"
    :class="{
      on: b.active,
      'has-text': !b.def.icon,
      'has-label': !!b.def.icon && showLabels,
    }"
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
  width: auto;
  min-width: 36px;
  height: 28px;
  border-radius: 14px;
  border: none;
  /* 组内 item（参考 toolbar）：底色由所在 .lg-toolbar-group 玻璃组提供。 */
  background: transparent;
  color: var(--bdg-text-dim);
  cursor: pointer;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  padding: 0 6px;
  gap: 4px;
  font-family: inherit;
  transition:
    background-color 0.12s ease,
    color 0.12s ease;
}
.icon-btn:hover {
  color: var(--bdg-text);
}
.icon-btn.on {
  color: var(--bdg-accent);
  background: transparent;
}
.icon-btn.has-text {
  width: auto;
  min-width: var(--bdg-ctl-md);
  padding: 0 var(--bdg-space-tight);
}
.icon-btn.has-label {
  width: auto;
  min-width: var(--bdg-ctl-md);
  padding: 0 var(--bdg-space-tight);
  gap: var(--bdg-space-micro);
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
