<script setup lang="ts">
import { computed, ref } from "vue";
import { useI18n } from "vue-i18n";
import { requestThemeSwitch } from "../../theme-runtime";

const props = withDefaults(defineProps<{ inSidebar?: boolean }>(), {
  inSidebar: false,
});

const { t } = useI18n();
const busy = ref(false);
// The theme only changes via a full page navigation, so read the boot-time
// attribute once instead of caching a non-reactive DOM read in a computed.
const isGlass =
  document.documentElement.getAttribute("data-bdg-theme") === "glass";
const label = computed(() => t("settings.experimental.liquidGlass"));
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
  <div
    id="lg-experimental-group"
    class="lg-exp-group"
    :class="{ 'lg-exp-in-sidebar': props.inSidebar }"
  >
    <div class="lg-exp-title">{{ t("settings.experimental.section") }}</div>
    <div class="lg-exp-row" @click="toggleTheme">
      <span class="lg-exp-icon" aria-hidden="true">
        <svg
          viewBox="0 0 24 24"
          width="18"
          height="18"
          fill="none"
          stroke="currentColor"
          stroke-width="1.5"
          stroke-linecap="round"
          stroke-linejoin="round"
        >
          <path
            d="M12 22a7 7 0 0 0 7-7c0-2-1-3.9-3-5.5s-3.5-4-4-6.5c-.5 2.5-2 4.9-4 6.5C6 11.1 5 13 5 15a7 7 0 0 0 7 7z"
          />
        </svg>
      </span>
      <span class="lg-exp-label">{{ label }}</span>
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
</template>
