<script setup lang="ts">
import { onBeforeUnmount, ref, watch } from "vue";
import { useI18n } from "vue-i18n";
import { Info } from "@lucide/vue";
import { useSettingsStore } from "@renderer/stores/settings";
import { patchSettings } from "@renderer/services/settingsPersistence";
import { toast } from "@renderer/ui/toast";
import UiButton from "../../ui/UiButton.vue";
import UiInput from "../../ui/UiInput.vue";

const { t } = useI18n();
const settings = useSettingsStore();

const appVersion = __APP_VERSION__;

// Edit a local draft and commit on blur / Enter so spaces can be typed and a
// half-finished name is never persisted.
const appNameDraft = ref(settings.settings.appName);
watch(
  () => settings.settings.appName,
  (v) => {
    appNameDraft.value = v;
  },
);
function commitAppName(): void {
  const next = appNameDraft.value.trim();
  appNameDraft.value = next;
  if (next !== settings.settings.appName) void patchSettings({ appName: next });
}
onBeforeUnmount(commitAppName);

const pv =
  typeof process !== "undefined" && process.versions ? process.versions : null;
const runtime = Object.freeze({
  node: pv?.node ?? "--",
  chrome: pv?.chrome ?? "--",
  electron: pv?.electron ?? "--",
});

const checkUpdateBusy = ref(false);
async function onCheckUpdates(): Promise<void> {
  checkUpdateBusy.value = true;
  try {
    const res = await window.api.checkForUpdates();
    if (res.status === "update")
      toast.success(
        t("settings.about.updateAvailable", { version: res.version ?? "" }),
      );
    else if (res.status === "current") toast.info(t("settings.about.upToDate"));
    else if (res.status === "unsupported")
      toast.info(t("settings.about.updateUnsupported"));
    else toast.error(t("settings.about.updateError"));
  } finally {
    checkUpdateBusy.value = false;
  }
}
</script>

<template>
  <div class="about-card">
    <div class="about-logo">
      <Info class="size-8" />
    </div>
    <div class="about-info">
      <UiInput
        v-model="appNameDraft"
        size="sm"
        class="about-name-input"
        :placeholder="t('app.name')"
        @blur="commitAppName"
        @keydown.enter="commitAppName"
      />
      <div class="muted">{{ t("app.hint") }}</div>
    </div>
  </div>
  <div class="about-update">
    <UiButton
      variant="solid"
      size="sm"
      :loading="checkUpdateBusy"
      @click="onCheckUpdates()"
    >
      {{ t("settings.about.checkUpdates") }}
    </UiButton>
    <p class="muted">{{ t("settings.about.checkUpdatesDesc") }}</p>
  </div>
  <dl class="about-meta">
    <dt>{{ t("settings.about.version") }}</dt>
    <dd>v{{ appVersion }}</dd>
    <dt>{{ t("settings.about.author") }}</dt>
    <dd>BUGJI</dd>
    <dt>{{ t("settings.about.tech") }}</dt>
    <dd>
      Electron · Vue 3 · TypeScript · Vite · Pinia · Tailwind CSS · Reka UI
    </dd>
    <dt>{{ t("settings.about.license") }}</dt>
    <dd>GNU GPL v3</dd>
    <dt>{{ t("settings.about.runtime") }}</dt>
    <dd>
      Node.js {{ runtime.node }} · Chromium {{ runtime.chrome }} · Electron
      {{ runtime.electron }}
    </dd>
  </dl>
</template>

<style scoped>
/* Identity card: a raised surface, not an accent-tinted block. */
.about-card {
  display: flex;
  align-items: center;
  gap: var(--bdg-space);
  padding: var(--bdg-space);
  background: var(--bdg-bg-raised);
  border: 1px solid var(--bdg-border);
  border-radius: var(--bdg-radius-xl);
}
.about-name-input {
  font-size: var(--bdg-fs-16);
  font-weight: 600;
  height: auto;
  padding-left: 0;
  padding-right: var(--bdg-space-micro);
  border-color: transparent;
  background: transparent;
  border-radius: var(--bdg-radius, 8px);
  cursor: text;
}
.about-name-input:focus {
  border-color: var(--bdg-border-strong);
  background: rgb(var(--bdg-neutral) / 0.1);
}
.about-update {
  margin-top: var(--bdg-space);
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  gap: var(--bdg-space-tight);
}
.about-update p {
  margin: 0;
  font-size: var(--bdg-fs-12);
}
.about-logo {
  font-size: var(--bdg-fs-34);
  color: var(--bdg-accent);
}
.about-info {
  display: flex;
  flex-direction: column;
  gap: var(--bdg-space-micro);
  flex: 1;
  min-width: 0;
}
.about-meta {
  display: grid;
  grid-template-columns: 96px 1fr;
  gap: var(--bdg-space-tight) var(--bdg-space);
  margin-top: var(--bdg-space);
}
.about-meta dt {
  color: var(--bdg-text-dim);
}
.about-meta dd {
  margin: 0;
  font-family: var(--bdg-font-mono);
  font-variant-numeric: tabular-nums lining-nums;
  font-size: var(--bdg-fs-12);
  overflow-wrap: anywhere;
}
</style>
