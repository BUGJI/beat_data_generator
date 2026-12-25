<script setup lang="ts">
import { computed, ref } from "vue";
import { useI18n } from "vue-i18n";
import { openAudioDialog, relinkAudio } from "../services/audioIO";
import { patchSettings } from "../services/settingsPersistence";
import { analysis, applyDetectedBpm, analyzeCurrent } from "../analysis";
import { SNAP_DIVISIONS } from "../metrics";
import { parseGridDenominator } from "../grid";
import { BPM_MIN } from "../tempo";
import { resetTapTempo, tapTempo, tapTempoState } from "../services/tapTempo";
import { resolveTheme, type ThemeOverrides } from "../theme";
import {
  AlignJustify,
  ArrowRight,
  Check,
  Clock,
  Grid2x2,
  ListChecks,
  Magnet,
  Sparkles,
} from "@lucide/vue";
import { BEAT_FX_IDS, type BeatFxId } from "@shared/beatFx";
import {
  useProjectStore,
  setBaseBpm,
  setBeatsPerBar,
  setOffset,
  alignMarkersToStep,
  setGridDiv,
} from "../stores/project";
import { useTransportStore, clickFollow } from "../stores/transport";
import { useSettingsStore } from "../stores/settings";
import { beatFxSelected, toggleBeatFxSelected } from "../stores/beatFx";
import { useViewStore } from "../stores/view";
import { useUiStore, toggleTimeAlign } from "../stores/ui";
import { useBeatFlash } from "./project/useBeatFlash";
import { useProjectStats } from "./project/useProjectStats";
import UiButton from "./ui/UiButton.vue";
import UiCombobox from "./ui/UiCombobox.vue";
import UiDropdownItem from "./ui/UiDropdownItem.vue";
import UiIconButton from "./ui/UiIconButton.vue";
import UiMenu from "./ui/UiMenu.vue";
import UiNumberInput from "./ui/UiNumberInput.vue";
import PluginBarButtons from "./PluginBarButtons.vue";
import { isGlassTheme } from "../theme-mode";

const isGlass = isGlassTheme();
const project = useProjectStore();
const transport = useTransportStore();
const settings = useSettingsStore();
const view = useViewStore();
const ui = useUiStore();

const themeSpec = computed(() =>
  resolveTheme(
    settings.settings.themePreset,
    settings.settings.themeOverrides as ThemeOverrides,
  ),
);

const { t } = useI18n();

// ---- beat indicators ----
// left: lights on every marker passed; right: lights when >=2 markers coincide,
// colour mapping to how many markers share the instant. Both fade in 0.1s and
// can be re-triggered (interrupted) by the next event.
const { beatStyle, overlapStyle } = useBeatFlash(themeSpec);

const FX_LABEL_KEY: Record<BeatFxId, string> = {
  laneGlow: "follow.fxLaneGlow",
  markerFlash: "follow.fxMarkerFlash",
};
/** Secondary readouts follow the settings toggle; the quick row always shows. */
const chipsMode = computed(() => settings.settings.projectBarChips);
const fxMenuOpen = ref(false);
const fxSelectedAny = computed(() => BEAT_FX_IDS.some(beatFxSelected));
const fxActive = computed(
  () => settings.settings.beatFxMaster && fxSelectedAny.value,
);
const fxTitle = computed(() => t("follow.fxQuickTip"));

/** Show short text labels beside the quick-action icons (settings toggle). */
const quickLabels = computed(() => settings.settings.quickBarLabels);
const quickLabel = (key: string): string | undefined =>
  quickLabels.value ? t(key) : undefined;

function onFxSelect(value: string): void {
  // Checking only fixes the set; the left-click master switch turns it on/off.
  toggleBeatFxSelected(value as BeatFxId);
}

/** Left-click master switch for every checked effect. */
function toggleMasterFx(): void {
  if (fxMenuOpen.value) {
    fxMenuOpen.value = false;
    return;
  }
  // Nothing checked yet: open the list instead of toggling a dead switch.
  if (!fxSelectedAny.value) {
    fxMenuOpen.value = true;
    return;
  }
  void patchSettings({ beatFxMaster: !settings.settings.beatFxMaster });
}

/**
 * Left-click toggles every checked effect; right-click opens the checkbox
 * list. Capture-phase handling in the wrapper toggles master without letting
 * the menu trigger swallow the click; clicks inside the morphing menu card
 * are ignored so menu items can toggle effects and keep the menu open.
 * Enter/Space are handled directly for the same reason; ArrowDown still opens
 * the menu.
 */
function onFxClick(e: MouseEvent): void {
  if (e.button !== 0) return;
  if (
    e.target instanceof Element &&
    e.target.closest(".lg-menu-card, .lg-menu-host, [role=menu]")
  )
    return;
  e.stopPropagation();
  toggleMasterFx();
}

function onFxKeydown(e: KeyboardEvent): void {
  if (e.key !== "Enter" && e.key !== " ") return;
  if (
    e.target instanceof Element &&
    e.target.closest(".lg-menu-card, .lg-menu-host, [role=menu]")
  )
    return;
  e.stopPropagation();
  e.preventDefault();
  toggleMasterFx();
}

const audioName = computed(() => {
  const n = project.audioName;
  if (!n) return "";
  return n.split(/[\\/]/).pop() ?? n;
});
const baseBpm = computed({
  get: () => project.baseBpm,
  set: (v: number | undefined) => {
    setBaseBpm(v ?? 120);
  },
});
const beatsPerBar = computed({
  get: () => project.beatsPerBar,
  set: (v: number) => setBeatsPerBar(v),
});

const offset = computed({
  get: () => project.offsetMs,
  set: (v: number | undefined) => {
    setOffset(v ?? 0);
  },
});

const {
  hasAudio,
  followOn,
  followTip,
  durationLabel,
  sampleRateLabel,
  barMsLabel,
  lastBeatLabel,
  markersLabel,
  zoomLabel,
  followValueLabel,
  followValueTip,
} = useProjectStats();

/** When the chips are forced to "core", keep the hidden readouts discoverable. */
const foldedChipsTip = computed(() =>
  chipsMode.value === "core"
    ? t("sidebar.foldedReadouts", {
        zoom: zoomLabel.value,
        duration: durationLabel.value,
        sampleRate: sampleRateLabel.value,
        lastBeat: lastBeatLabel.value,
        grid: barMsLabel.value,
      })
    : undefined,
);

function wheelOffset(e: WheelEvent): void {
  const step = Math.sign(e.deltaY) * 5;
  const cur = project.offsetMs;
  const v = cur - step;
  if (v !== cur) offset.value = v;
}

function toggleSnap(): void {
  view.snapEnabled = !view.snapEnabled;
}

function onAlignMarkers(): void {
  alignMarkersToStep();
}

function onTapTempo(e: MouseEvent): void {
  if (e.shiftKey) resetTapTempo();
  else tapTempo();
}

// dev "free input" toggle relaxes numeric bounds/precision while typing
const freeInput = computed(() => settings.settings.devFreeInput);

// ---- beat grid / snap division: pick a preset or type a custom denominator ----

const snapOptions = computed<Array<{ value: number; label: string }>>(() => {
  const custom = project.gridDiv;
  const list = SNAP_DIVISIONS.map((d) => ({
    value: d as number,
    label: `1/${d}`,
  }));
  if (!list.some((o) => o.value === custom)) {
    list.push({ value: custom, label: `1/${custom}` });
    list.sort((a, b) => a.value - b.value);
  }
  return list;
});

const snapDivModel = computed({
  get: () => String(project.gridDiv),
  set: (v: string) => {
    const d = parseGridDenominator(v);
    if (d !== null) setGridDiv(d);
  },
});

const snapSelectOptions = computed(() =>
  snapOptions.value.map((o) => ({ value: String(o.value), label: o.label })),
);

const detecting = ref(false);

async function onDetectBpm(): Promise<void> {
  if (detecting.value) return;
  if (analysis.bpm != null && !analysis.analyzing) {
    detecting.value = true;
    try {
      applyDetectedBpm();
    } finally {
      detecting.value = false;
    }
    return;
  }
  detecting.value = true;
  try {
    await analyzeCurrent();
    applyDetectedBpm();
  } finally {
    detecting.value = false;
  }
}
</script>

<template>
  <section class="projectbar">
    <div class="pb-left">
      <div class="song-row">
        <div class="song-info" :class="{ none: !audioName }">
          <div class="song-name" :title="audioName">
            {{ audioName || t("sidebar.noSong") }}
          </div>
        </div>
        <UiButton
          v-if="!hasAudio"
          variant="solid"
          size="sm"
          class="liquid-tinted"
          @click="openAudioDialog()"
        >
          {{ t("sidebar.chooseSong") }}
        </UiButton>
        <UiButton v-else size="sm" class="liquid-tinted" @click="relinkAudio()">
          {{ t("sidebar.relink") }}
        </UiButton>
      </div>

      <div class="param-grid">
        <label class="field">
          <span class="field-label" :title="t('sidebar.bpmTooltip')">
            {{ t("sidebar.baseBpm") }}
          </span>
          <div class="bpm-row">
            <UiNumberInput
              v-model="baseBpm"
              :min="freeInput ? undefined : BPM_MIN"
              :step="1"
              :precision="freeInput ? undefined : 1"
              class="bpm-input"
            />
            <div class="tb-plain">
              <UiButton
                size="sm"
                :liquid="false"
                class="detect-btn"
                :title="t('sidebar.detectBpmTip')"
                :loading="detecting"
                :disabled="detecting || analysis.analyzing"
                @click="onDetectBpm"
              >
                {{ t("sidebar.detectBpm") }}
              </UiButton>
              <UiButton
                size="sm"
                :liquid="false"
                class="tap-btn"
                :title="t('sidebar.tapTempoTip')"
                @click="onTapTempo"
              >
                {{ t("sidebar.tapTempo") }}
                <span v-if="tapTempoState.count > 1" class="tap-count num">
                  {{ tapTempoState.count }}
                </span>
              </UiButton>
            </div>
          </div>
        </label>
        <label class="field">
          <span class="field-label" :title="t('sidebar.offsetTooltip')">
            {{ t("sidebar.offset") }}
          </span>
          <UiNumberInput
            v-model="offset"
            :step="5"
            @wheel.prevent="wheelOffset"
          />
        </label>
      </div>

      <div class="snap-grid">
        <label class="field">
          <span class="field-label" :title="t('sidebar.snapDivTip')">
            {{ t("sidebar.snapToGrid") }}
          </span>
          <div class="snap-ctl">
            <UiCombobox
              v-model="snapDivModel"
              size="sm"
              class="snap-select"
              creatable
              :label="t('sidebar.snapToGrid')"
              :options="snapSelectOptions"
            />
            <span class="snap-unit">{{ t("sidebar.snapUnit") }}</span>
          </div>
        </label>
        <label class="field">
          <span class="field-label" :title="t('sidebar.beatsPerBarTip')">
            {{ t("sidebar.beatsPerBar") }}
          </span>
          <div class="snap-ctl">
            <UiNumberInput
              v-model="beatsPerBar"
              :min="freeInput ? undefined : 1"
              :max="freeInput ? undefined : 16"
              :step="1"
              :precision="0"
              class="beats-input"
              :label="t('sidebar.beatsPerBar')"
            />
            <span class="snap-unit">{{ t("sidebar.beatUnit") }}</span>
          </div>
        </label>
      </div>

      <div
        v-if="transport.audioMissing || transport.audioConflict"
        class="warn"
      >
        {{
          transport.audioConflict
            ? t("dialogs.audioMismatch")
            : t("dialogs.audioMissing")
        }}
        <UiButton size="sm" variant="soft" @click="relinkAudio()">
          {{ t("sidebar.relink") }}
        </UiButton>
      </div>
    </div>

    <div class="pb-right">
      <div
        class="pb-chips"
        :class="`chips-${chipsMode}`"
        :title="foldedChipsTip"
      >
        <div class="chip">
          <span class="chip-k">{{ t("sidebar.markers") }}</span>
          <span class="chip-v num">{{ markersLabel }}</span>
        </div>
        <div class="chip">
          <span class="chip-k" :title="followValueTip">{{
            t("sidebar.followTrigger")
          }}</span>
          <span class="chip-v num" :title="followValueTip">{{
            followValueLabel
          }}</span>
        </div>
        <div class="chip chip-extra">
          <span class="chip-k">{{ t("sidebar.zoom") }}</span>
          <span class="chip-v num">{{ zoomLabel }}</span>
        </div>
        <div class="chip chip-extra">
          <span class="chip-k">{{ t("sidebar.duration") }}</span>
          <span class="chip-v num">{{ durationLabel }}</span>
        </div>
        <div class="chip chip-extra">
          <span class="chip-k">{{ t("sidebar.sampleRate") }}</span>
          <span class="chip-v num">{{ sampleRateLabel }}</span>
        </div>
        <div class="chip chip-extra">
          <span class="chip-k">{{ t("sidebar.lastMark") }}</span>
          <span class="chip-v num">{{ lastBeatLabel }}</span>
        </div>
        <div class="chip chip-extra">
          <span class="chip-k">{{ t("sidebar.gridShows") }}</span>
          <span class="chip-v num">{{ barMsLabel }}</span>
        </div>
      </div>

      <div class="pb-quick" :class="{ 'with-labels': quickLabels }">
        <span
          class="beat-ind"
          :style="beatStyle"
          :title="t('follow.beatTip')"
        />
        <span
          class="beat-ind beat-overlap"
          :style="overlapStyle"
          :title="t('follow.overlapTip')"
        />
        <div class="pb-group" role="group">
          <UiIconButton
            :title="followTip"
            :active="followOn"
            :pressed="followOn"
            bare
            :label="quickLabel('follow.lblFollow')"
            @click="clickFollow()"
          >
            <ArrowRight :size="15" />
          </UiIconButton>
          <span class="quick-divider" />
          <UiIconButton
            :title="t('sidebar.snapToGrid')"
            :active="view.snapEnabled"
            :pressed="view.snapEnabled"
            bare
            :label="quickLabel('follow.lblSnap')"
            @click="toggleSnap()"
          >
            <Grid2x2 :size="15" />
          </UiIconButton>
          <UiIconButton
            :title="t('follow.magnetTip')"
            :active="view.magnetEnabled"
            :pressed="view.magnetEnabled"
            bare
            :disabled="!view.snapEnabled"
            :label="quickLabel('follow.lblMagnet')"
            @click="view.magnetEnabled = !view.magnetEnabled"
          >
            <Magnet :size="15" />
          </UiIconButton>
        </div>
        <span v-if="!isGlass" class="quick-divider" />
        <div class="pb-group" role="group">
          <UiIconButton
            :title="t('follow.quickTip')"
            :active="ui.quickPlace"
            :pressed="ui.quickPlace"
            bare
            :label="quickLabel('follow.lblPlace')"
            @click="ui.quickPlace = !ui.quickPlace"
          >
            <ListChecks :size="15" />
          </UiIconButton>
          <span v-if="!isGlass" class="quick-divider" />
          <span
            class="fx-quick"
            @click.capture="onFxClick"
            @keydown.capture="onFxKeydown"
            @contextmenu.prevent="fxMenuOpen = true"
          >
            <UiMenu v-model:open="fxMenuOpen" @select="onFxSelect">
              <template #trigger>
                <UiIconButton
                  :title="fxTitle"
                  :active="fxActive"
                  :pressed="fxActive"
                  bare
                  class="fx-btn"
                  :label="quickLabel('follow.lblFx')"
                >
                  <Sparkles :size="15" />
                </UiIconButton>
              </template>
              <template v-if="isGlass">
                <button
                  v-for="fx in BEAT_FX_IDS"
                  :key="fx"
                  type="button"
                  role="menuitem"
                  class="fx-item"
                  :class="{ on: beatFxSelected(fx) }"
                  :aria-checked="beatFxSelected(fx)"
                  :title="t('follow.fxTip')"
                  @click.prevent.stop="onFxSelect(fx)"
                >
                  <Check v-if="beatFxSelected(fx)" :size="14" />
                  <span v-else class="w-[14px]" />
                  <span>{{ t(FX_LABEL_KEY[fx]) }}</span>
                </button>
              </template>
              <template v-else>
                <UiDropdownItem
                  v-for="fx in BEAT_FX_IDS"
                  :key="fx"
                  :value="fx"
                  keep-open
                  :title="t('follow.fxTip')"
                >
                  <Check v-if="beatFxSelected(fx)" :size="14" />
                  <span v-else class="w-[14px]" />
                  <span>{{ t(FX_LABEL_KEY[fx]) }}</span>
                </UiDropdownItem>
              </template>
            </UiMenu>
          </span>
          <span v-if="isGlass" class="quick-divider" />
          <UiIconButton
            :title="t('follow.timeAlignTip')"
            :active="ui.timeAlign"
            :pressed="ui.timeAlign"
            bare
            :label="quickLabel('follow.lblTimeAlign')"
            @click="toggleTimeAlign()"
          >
            <Clock :size="15" />
          </UiIconButton>
          <UiIconButton
            :title="t('follow.alignTip')"
            bare
            :label="quickLabel('follow.lblAlign')"
            @click="onAlignMarkers"
          >
            <AlignJustify :size="15" />
          </UiIconButton>
        </div>
        <PluginBarButtons />
      </div>
    </div>
  </section>
</template>

<style scoped>
/* Theme-scoped styles: live glass block, then the preserved classic block. */
:where(html[data-bdg-theme="glass"]) .projectbar {
  flex: none;
  display: flex;
  align-items: stretch;
  background: var(--bdg-bg-panel);
  border-bottom: 1px solid var(--bdg-border);
  min-height: 0;
}
:where(html[data-bdg-theme="glass"]) .pb-left {
  width: var(--bdg-left-w);
  flex: none;
  padding: var(--bdg-space-tight) var(--bdg-space) var(--bdg-space);
  border-right: 1px solid var(--bdg-border);
  display: flex;
  flex-direction: column;
  gap: var(--bdg-space-tight);
}
:where(html[data-bdg-theme="glass"]) .song-row {
  display: flex;
  align-items: center;
  gap: var(--bdg-space-tight);
}
:where(html[data-bdg-theme="glass"]) .song-info {
  flex: 1;
  min-width: 0;
}
:where(html[data-bdg-theme="glass"]) .song-name {
  font-size: var(--bdg-fs-13);
  font-weight: 600;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
:where(html[data-bdg-theme="glass"]) .song-info.none .song-name {
  color: var(--bdg-text-dim);
  font-weight: 400;
}
:where(html[data-bdg-theme="glass"]) .param-grid {
  display: grid;
  grid-template-columns: minmax(0, 2fr) minmax(0, 1fr);
  gap: var(--bdg-space-tight);
}
:where(html[data-bdg-theme="glass"]) .field {
  display: flex;
  flex-direction: column;
  /* Label and its control are one unit: micro gap, not a section gap. */
  gap: var(--bdg-space-micro);
}
:where(html[data-bdg-theme="glass"]) .field-label {
  font-size: var(--bdg-fs-11);
  color: var(--bdg-text-dim);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
:where(html[data-bdg-theme="glass"]) .bpm-row {
  display: flex;
  align-items: center;
  gap: var(--bdg-space-tight);
}
:where(html[data-bdg-theme="glass"]) .bpm-input {
  flex: 1;
  min-width: 0;
}
:where(html[data-bdg-theme="glass"]) .detect-btn {
  flex: none;
}
:where(html[data-bdg-theme="glass"]) .tap-btn {
  flex: none;
  gap: var(--bdg-space-micro);
}
:where(html[data-bdg-theme="glass"]) .tap-count {
  font-size: var(--bdg-fs-10);
  color: var(--bdg-text-dim);
}
:where(html[data-bdg-theme="glass"]) .snap-grid {
  display: grid;
  grid-template-columns: minmax(0, 1fr) minmax(0, 1fr);
  gap: var(--bdg-space-tight);
}
:where(html[data-bdg-theme="glass"]) .snap-ctl {
  display: flex;
  align-items: center;
  gap: var(--bdg-space-tight);
}
:where(html[data-bdg-theme="glass"]) .snap-select {
  flex: 1;
  min-width: 0;
}
:where(html[data-bdg-theme="glass"]) .beats-input {
  width: 60px;
  flex: none;
}
:where(html[data-bdg-theme="glass"]) .snap-unit {
  flex: none;
  font-size: var(--bdg-fs-11);
  color: var(--bdg-text-dim);
  white-space: nowrap;
}
:where(html[data-bdg-theme="glass"]) .warn {
  font-size: var(--bdg-fs-12);
  color: var(--bdg-amber);
  display: flex;
  align-items: center;
  gap: var(--bdg-space-tight);
}
:where(html[data-bdg-theme="glass"]) .pb-right {
  flex: 1;
  min-width: 0;
  display: flex;
  flex-direction: column;
  justify-content: center;
  gap: var(--bdg-space-tight);
  padding: var(--bdg-space-tight) var(--bdg-space);
}
:where(html[data-bdg-theme="glass"]) .pb-chips {
  display: flex;
  align-items: center;
  gap: var(--bdg-space);
  flex-wrap: wrap;
}
:where(html[data-bdg-theme="glass"]) .pb-quick {
  display: flex;
  align-items: center;
  gap: 8px;
}
:where(html[data-bdg-theme="glass"]) .pb-group {
  gap: 2px;
  max-width: 100%;
}
:where(html[data-bdg-theme="glass"]) .pb-quick .fx-quick {
  display: inline-flex;
  align-items: center;
}
:where(html[data-bdg-theme="glass"]) .pb-quick.with-labels {
  flex-wrap: wrap;
  row-gap: var(--bdg-space-micro);
}
:where(html[data-bdg-theme="glass"]) .beat-ind {
  flex: none;
  width: 16px;
  height: 16px;
  border-radius: var(--bdg-radius-xs);
  background-color: rgb(var(--bdg-neutral) / 0.14);
}
:where(html[data-bdg-theme="glass"]) .beat-overlap {
  border-radius: 50%;
}
:where(html[data-bdg-theme="glass"]) .quick-divider {
  width: 1px;
  height: 14px;
  background: rgb(255 255 255 / 0.14);
  margin: 0 2px;
  flex: none;
}
:where(html[data-bdg-theme="glass"]) .pb-chips.chips-core .chip-extra {
  display: none;
}
:where(html[data-bdg-theme="glass"]) .chip {
  display: flex;
  flex-direction: column;
  gap: var(--bdg-space-micro);
}
:where(html[data-bdg-theme="glass"]) .chip-k {
  font-size: var(--bdg-fs-10);
  color: var(--bdg-text-dim);
}
:where(html[data-bdg-theme="glass"]) .chip-v {
  font-size: var(--bdg-fs-13);
  color: var(--bdg-text);
  font-weight: 600;
}
@media (max-width: 1280px) {
  :where(html[data-bdg-theme="glass"]) .pb-chips {
    gap: var(--bdg-space-tight);
  }
}
@media (max-width: 1120px) {
  :where(html[data-bdg-theme="glass"]) .pb-right {
    padding: var(--bdg-space-tight) var(--bdg-space);
  }
  :where(html[data-bdg-theme="glass"]) .pb-chips {
    gap: var(--bdg-space-tight);
  }
  :where(html[data-bdg-theme="glass"]) .pb-chips.chips-auto .chip-extra {
    display: none;
  }
}
@media (max-width: 1024px) {
  :where(html[data-bdg-theme="glass"]) .pb-quick {
    flex-wrap: wrap;
    row-gap: var(--bdg-space-micro);
  }
}
:where(html[data-bdg-theme="classic"]) .projectbar {
  flex: none;
  display: flex;
  align-items: stretch;
  background: var(--bdg-bg-panel);
  border-bottom: 1px solid var(--bdg-border);
  min-height: 0;
}
:where(html[data-bdg-theme="classic"]) .pb-left {
  width: var(--bdg-left-w);
  flex: none;
  padding: var(--bdg-space-tight) var(--bdg-space) var(--bdg-space);
  border-right: 1px solid var(--bdg-border);
  display: flex;
  flex-direction: column;
  gap: var(--bdg-space-tight);
}
:where(html[data-bdg-theme="classic"]) .song-row {
  display: flex;
  align-items: center;
  gap: var(--bdg-space-tight);
}
:where(html[data-bdg-theme="classic"]) .song-info {
  flex: 1;
  min-width: 0;
}
:where(html[data-bdg-theme="classic"]) .song-name {
  font-size: var(--bdg-fs-13);
  font-weight: 600;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
:where(html[data-bdg-theme="classic"]) .song-info.none .song-name {
  color: var(--bdg-text-dim);
  font-weight: 400;
}
:where(html[data-bdg-theme="classic"]) .param-grid {
  display: grid;
  grid-template-columns: minmax(0, 2fr) minmax(0, 1fr);
  gap: var(--bdg-space-tight);
}
:where(html[data-bdg-theme="classic"]) .field {
  display: flex;
  flex-direction: column;
  /* Label and its control are one unit: micro gap, not a section gap. */
  gap: var(--bdg-space-micro);
}
:where(html[data-bdg-theme="classic"]) .field-label {
  font-size: var(--bdg-fs-11);
  color: var(--bdg-text-dim);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
:where(html[data-bdg-theme="classic"]) .bpm-row {
  display: flex;
  align-items: center;
  gap: var(--bdg-space-tight);
}
:where(html[data-bdg-theme="classic"]) .bpm-input {
  flex: 1;
  min-width: 0;
}
:where(html[data-bdg-theme="classic"]) .detect-btn {
  flex: none;
}
:where(html[data-bdg-theme="classic"]) .tap-btn {
  flex: none;
  gap: var(--bdg-space-micro);
}
:where(html[data-bdg-theme="classic"]) .tap-count {
  font-size: var(--bdg-fs-10);
  color: var(--bdg-text-dim);
}
:where(html[data-bdg-theme="classic"]) .snap-grid {
  display: grid;
  grid-template-columns: minmax(0, 1fr) minmax(0, 1fr);
  gap: var(--bdg-space-tight);
}
:where(html[data-bdg-theme="classic"]) .snap-ctl {
  display: flex;
  align-items: center;
  gap: var(--bdg-space-tight);
}
:where(html[data-bdg-theme="classic"]) .snap-select {
  flex: 1;
  min-width: 0;
}
:where(html[data-bdg-theme="classic"]) .beats-input {
  width: 60px;
  flex: none;
}
:where(html[data-bdg-theme="classic"]) .snap-unit {
  flex: none;
  font-size: var(--bdg-fs-11);
  color: var(--bdg-text-dim);
  white-space: nowrap;
}
:where(html[data-bdg-theme="classic"]) .warn {
  font-size: var(--bdg-fs-12);
  color: var(--bdg-amber);
  display: flex;
  align-items: center;
  gap: var(--bdg-space-tight);
}
:where(html[data-bdg-theme="classic"]) .pb-right {
  flex: 1;
  min-width: 0;
  display: flex;
  flex-direction: column;
  justify-content: center;
  gap: var(--bdg-space-tight);
  padding: var(--bdg-space-tight) var(--bdg-space);
}
:where(html[data-bdg-theme="classic"]) .pb-chips {
  display: flex;
  align-items: center;
  gap: var(--bdg-space);
  flex-wrap: wrap;
}
:where(html[data-bdg-theme="classic"]) .pb-quick {
  display: flex;
  align-items: center;
  gap: var(--bdg-space-tight);
  padding-top: var(--bdg-space-tight);
  border-top: 1px solid var(--bdg-border);
}
/* Labels widen every button, so let the row wrap instead of overflowing. */
:where(html[data-bdg-theme="classic"]) .pb-quick.with-labels {
  flex-wrap: wrap;
  row-gap: var(--bdg-space-micro);
}
/* Beat / overlap lights: a plain surface that fills with colour on a pulse. */
:where(html[data-bdg-theme="classic"]) .beat-ind {
  flex: none;
  width: 16px;
  height: 16px;
  border-radius: var(--bdg-radius-xs);
  background-color: rgb(var(--bdg-neutral) / 0.14);
}
:where(html[data-bdg-theme="classic"]) .beat-overlap {
  border-radius: 50%;
}
:where(html[data-bdg-theme="classic"]) .quick-divider {
  width: 1px;
  height: 16px;
  background: var(--bdg-border);
  margin: 0 var(--bdg-space-micro);
  flex: none;
}
/* Readout chips: "core" always folds the secondary ones; "auto" folds them on
   narrow windows, where the quick row already wraps. */
:where(html[data-bdg-theme="classic"]) .pb-chips.chips-core .chip-extra {
  display: none;
}
:where(html[data-bdg-theme="classic"]) .chip {
  display: flex;
  flex-direction: column;
  gap: var(--bdg-space-micro);
}
:where(html[data-bdg-theme="classic"]) .chip-k {
  font-size: var(--bdg-fs-10);
  color: var(--bdg-text-dim);
}
:where(html[data-bdg-theme="classic"]) .chip-v {
  font-size: var(--bdg-fs-13);
  color: var(--bdg-text);
  font-weight: 600;
}
/* Narrow windows: tighten gaps, then let the quick row wrap instead of
   squeezing the stage controls. "auto" readouts fold at the same breakpoint. */
@media (max-width: 1280px) {
  :where(html[data-bdg-theme="classic"]) .pb-chips {
    gap: var(--bdg-space-tight);
  }
}
@media (max-width: 1120px) {
  :where(html[data-bdg-theme="classic"]) .pb-right {
    padding: var(--bdg-space-tight) var(--bdg-space);
  }
  :where(html[data-bdg-theme="classic"]) .pb-chips {
    gap: var(--bdg-space-tight);
  }
  :where(html[data-bdg-theme="classic"]) .pb-chips.chips-auto .chip-extra {
    display: none;
  }
}
@media (max-width: 1024px) {
  :where(html[data-bdg-theme="classic"]) .pb-quick {
    flex-wrap: wrap;
    row-gap: var(--bdg-space-micro);
  }
}
:where(html[data-bdg-theme="classic"]) .tb-plain,
:where(html[data-bdg-theme="classic"]) .pb-group {
  display: contents;
}
</style>
