<script setup lang="ts">
import { computed, ref } from "vue";
import { useI18n } from "vue-i18n";
import { requestThemeSwitch } from "../../theme-runtime";

const { t } = useI18n();
const busy = ref(false);
// The theme only changes via a full page navigation, so read the boot-time
// attribute once instead of caching a non-reactive DOM read in a computed.
const isGlass =
  document.documentElement.getAttribute("data-bdg-theme") === "glass";
const label = computed(() => t("settings.experimental.liquidGlass"));
const desc = computed(() => t("settings.experimental.liquidGlassDesc"));
const tip = computed(() =>
  isGlass
    ? t("settings.experimental.disableTip")
    : t("settings.experimental.enableTip"),
);

async function toggleTheme(): Promise<void> {
  if (busy.value) return;
  busy.value = true;
  try {
    const result = await requestThemeSwitch();
    if (result === "webgl-unavailable") {
      window.alert(t("settings.experimental.webglUnavailable"));
    } else if (result === "save-failed") {
      window.alert(t("settings.experimental.saveFailed"));
    } else if (result === "recovery-pending") {
      window.alert(t("settings.experimental.recoveryPending"));
    }
  } finally {
    busy.value = false;
  }
}
</script>

<template>
  <div class="experimental-panel">
    <p class="experimental-intro">{{ t("settings.experimental.intro") }}</p>
    <div class="field-row" :data-search="label">
      <div class="field-info">
        <span class="field-name">{{ label }}</span>
        <span class="field-desc">{{ desc }}</span>
      </div>
      <div class="radio-cell switch-cell">
        <button
          type="button"
          class="liquid-switch lg-exp-switch"
          role="switch"
          :aria-checked="isGlass ? 'true' : 'false'"
          :aria-label="label"
          :title="tip"
          :disabled="busy"
          @click.stop="toggleTheme"
        ></button>
      </div>
    </div>
  </div>
</template>

<style scoped>
.experimental-intro {
  margin: 0;
  padding: 0 0 var(--bdg-space-tight);
  font-size: var(--bdg-fs-12);
  line-height: 1.55;
  color: var(--bdg-text-dim);
}
.field-row {
  border-bottom: none;
}
</style>
