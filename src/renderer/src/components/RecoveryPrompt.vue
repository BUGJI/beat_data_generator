<script setup lang="ts">
import { nextTick, onBeforeUnmount, onMounted, ref, watch } from "vue";
import { useI18n } from "vue-i18n";
import { X } from "@lucide/vue";
import {
  discardOfferRecovery,
  recoveryOffer,
  restoreOfferRecovery,
  snoozeOfferRecovery,
} from "../services/projectIO";
import UiButton from "./ui/UiButton.vue";

/**
 * Startup prompt for a crash-recovery snapshot. Unlike a transient toast it
 * forces an explicit decision: recover the document, discard the snapshot, or
 * defer it (which also records the snapshot so it is not asked again).
 */
const { t } = useI18n();

const busy = ref(false);
const restoreBtn = ref<InstanceType<typeof UiButton> | null>(null);

watch(recoveryOffer, async (offer) => {
  if (!offer) return;
  busy.value = false;
  await nextTick();
  (restoreBtn.value?.$el as HTMLElement | undefined)?.focus();
});

async function restore(): Promise<void> {
  if (busy.value) return;
  busy.value = true;
  try {
    await restoreOfferRecovery();
  } finally {
    busy.value = false;
  }
}

function discard(): void {
  discardOfferRecovery();
}

/** Escape and the close button defer rather than destroy the snapshot. */
function later(): void {
  snoozeOfferRecovery();
}

function onWindowKey(e: KeyboardEvent): void {
  if (!recoveryOffer.value || e.key !== "Escape") return;
  e.preventDefault();
  later();
}

onMounted(() => window.addEventListener("keydown", onWindowKey));
onBeforeUnmount(() => window.removeEventListener("keydown", onWindowKey));
</script>

<template>
  <Teleport to="body">
    <div v-if="recoveryOffer" class="mask" @click.self="later">
      <div
        class="panel"
        role="dialog"
        aria-modal="true"
        data-recovery-prompt
        :aria-label="t('dialogs.recoveryTitle')"
      >
        <header class="head">
          <span class="title">{{ t("dialogs.recoveryTitle") }}</span>
          <button
            class="close-x liquid-glass liquid-card-circle"
            data-liquid-icon="close"
            :title="t('a11y.close')"
            :aria-label="t('a11y.close')"
            @click="later"
          >
            <X class="size-3.5" />
          </button>
        </header>

        <div class="body">
          <p class="lead">{{ t("dialogs.recoveryDesc") }}</p>
          <div class="meta">
            <div v-if="recoveryOffer.time" class="meta-row">
              {{ t("dialogs.recoveryWhen", { time: recoveryOffer.time }) }}
            </div>
            <div v-if="recoveryOffer.projectName" class="meta-row muted">
              {{
                t("dialogs.recoveryProject", {
                  name: recoveryOffer.projectName,
                })
              }}
            </div>
          </div>
        </div>

        <footer class="foot">
          <UiButton size="sm" variant="danger" @click="discard">
            {{ t("dialogs.recoveryDiscard") }}
          </UiButton>
          <div class="spacer" />
          <UiButton size="sm" @click="later">
            {{ t("dialogs.recoveryLater") }}
          </UiButton>
          <UiButton
            ref="restoreBtn"
            variant="solid"
            size="sm"
            data-recovery-action="restore"
            :loading="busy"
            @click="restore"
          >
            {{ t("dialogs.recover") }}
          </UiButton>
        </footer>
      </div>
    </div>
  </Teleport>
</template>

<style scoped>
.mask {
  position: fixed;
  inset: 0;
  z-index: var(--bdg-z-modal);
  display: flex;
  align-items: center;
  justify-content: center;
  background: var(--bdg-mask);
  backdrop-filter: var(--bdg-blur);
}
.panel {
  width: min(440px, calc(100vw - 32px));
  display: flex;
  flex-direction: column;
  background: var(--bdg-menu);
  border: 1px solid var(--bdg-border-strong);
  border-radius: var(--bdg-radius-xl);
  box-shadow: 0 18px 50px var(--bdg-shadow);
  color: var(--bdg-text);
}
.head {
  display: flex;
  align-items: center;
  gap: var(--bdg-space-tight);
  padding: var(--bdg-space-tight) var(--bdg-space);
  border-bottom: 1px solid var(--bdg-border);
}
.title {
  font-size: var(--bdg-fs-14);
  font-weight: 600;
  letter-spacing: -0.01em;
}
.close-x {
  margin-left: auto;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: var(--bdg-ctl-sm);
  height: var(--bdg-ctl-sm);
  border: none;
  border-radius: var(--bdg-radius, 8px);
  background: transparent;
  color: var(--bdg-text-dim);
  cursor: pointer;
}
.close-x:hover {
  background: rgb(var(--bdg-neutral) / 0.12);
  color: var(--bdg-text);
}
.body {
  padding: var(--bdg-space);
  display: flex;
  flex-direction: column;
  gap: var(--bdg-space-tight);
}
.lead {
  font-size: var(--bdg-fs-13);
  line-height: 1.55;
}
.meta {
  display: flex;
  flex-direction: column;
  gap: 2px;
  font-size: var(--bdg-fs-12);
  color: var(--bdg-text-dim);
}
.meta-row {
  overflow-wrap: anywhere;
}
.foot {
  display: flex;
  align-items: center;
  gap: var(--bdg-space-tight);
  padding: var(--bdg-space-tight) var(--bdg-space);
  border-top: 1px solid var(--bdg-border);
}
.spacer {
  flex: 1;
}
</style>
