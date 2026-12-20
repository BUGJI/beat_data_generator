<script setup lang="ts">
import { computed, onBeforeUnmount, reactive, ref, watch } from "vue";
import { useI18n } from "vue-i18n";
import {
  useProjectStore,
  markersInTrack,
  addTrack,
  addTypedTrack,
  removeTrack,
  renameTrack,
  moveTrackTo,
  colorTrack,
  setTrackLocked,
  setTrackHidden,
  setBpmLocked,
  addNote,
} from "../stores/project";
import { closeCard } from "../stores/selection";
import { timeOfBeat, formatTime } from "../services/timeline";
import { motionMs } from "../services/motion";
import { undo } from "../services/history";
import { toast } from "../ui/toast";
import { lanesTotalH, useViewStore } from "../stores/view";
import { useTransportStore } from "../stores/transport";
import { useUiStore } from "../stores/ui";
import { useSettingsStore } from "../stores/settings";
import { BEAT_FX_DURATION_MS } from "@shared/beatFx";
import { RULER_H, BPM_LANE_H, MARKER_LANE_H } from "../metrics";
import type { MarkerTrack } from "../types";
import {
  ChevronLeft,
  ChevronRight,
  Eye,
  EyeOff,
  GripVertical,
  Lock,
  Plus,
  StickyNote,
  Timer,
  X,
} from "@lucide/vue";
import {
  trackTypes as typedTrackTypes,
  typeKeyOf,
  localeText,
} from "../plugins/registry";
import GlisseMenu from "./ui/GlisseMenu.vue";
import { isGlassTheme } from "../theme-mode";
import UiColorPicker from "./ui/UiColorPicker.vue";
import UiDropdownItem from "./ui/UiDropdownItem.vue";
import UiDropdownSeparator from "./ui/UiDropdownSeparator.vue";

const { t } = useI18n();
const isGlass = isGlassTheme();
const project = useProjectStore();
const transport = useTransportStore();
const ui = useUiStore();
const settings = useSettingsStore();
const view = useViewStore();

const markerRows = computed<
  Array<{ i: number; track: MarkerTrack; last: string }>
>(() => {
  const y = view.y;
  const vh = view.vh;
  const top = y - BPM_LANE_H;
  const bottom = y + vh - BPM_LANE_H;
  const first = Math.max(0, Math.floor(top / MARKER_LANE_H));
  const last = Math.min(
    project.tracks.length - 1,
    Math.ceil(bottom / MARKER_LANE_H),
  );
  const out: Array<{ i: number; track: MarkerTrack; last: string }> = [];
  for (let i = first; i <= last; i++) {
    const track = project.tracks[i];
    if (track) out.push({ i, track, last: lastFor(track.id) });
  }
  return out;
});

const typedAddItems = computed(() =>
  typedTrackTypes.map((tt) => ({
    key: typeKeyOf(tt.pluginId, tt.def.id),
    label: localeText(tt.def.trackName) || tt.def.id,
  })),
);

const addMenuOpen = ref(false);

function toggleAddMenu(): void {
  addMenuOpen.value = !addMenuOpen.value;
}

function onPickAdd(key: string): void {
  addMenuOpen.value = false;
  if (key) {
    const id = addTypedTrack(key);
    if (id) ui.activeTrackId = id;
  } else {
    const track = addTrack();
    ui.activeTrackId = track.id;
  }
}

function onAddNote(): void {
  addNote({
    timeMs: transport.positionMs,
    y: BPM_LANE_H + MARKER_LANE_H / 2,
  });
}

const isBpmRowVisible = computed(() => {
  const y = view.y;
  return BPM_LANE_H - y > 0 && 0 - y < view.vh;
});

function lastFor(trackId: string): string {
  const arr = markersInTrack(trackId);
  if (!arr.length) return "";
  return formatTime(timeOfBeat(arr[arr.length - 1].beat));
}

const activeTrackId = computed(() => {
  const id = ui.activeTrackId;
  if (id && project.tracks.some((track) => track.id === id)) return id;
  return project.tracks[0]?.id ?? null;
});

function clickTrack(id: string): void {
  ui.activeTrackId = id;
  closeCard();
}

function onRemoveTrack(track: MarkerTrack): void {
  if (!removeTrack(track.id)) return;
  if (ui.activeTrackId === track.id) ui.activeTrackId = null;
  toast.undo(
    t("dialogs.deletedTrack", {
      name: track.name || t("sidebar.trackName"),
    }),
    undo,
  );
}

const draggingTrackId = ref<string | null>(null);
const dropTrackId = ref<string | null>(null);

function onTrackDragStart(e: DragEvent, id: string): void {
  draggingTrackId.value = id;
  dropTrackId.value = null;
  e.dataTransfer?.setData("text/plain", id);
  if (e.dataTransfer) e.dataTransfer.effectAllowed = "move";
}

function onTrackDragOver(e: DragEvent, id: string): void {
  if (!draggingTrackId.value) return;
  e.preventDefault();
  if (draggingTrackId.value !== id) dropTrackId.value = id;
  if (e.dataTransfer) e.dataTransfer.dropEffect = "move";
}

function onTrackDrop(e: DragEvent, id: string): void {
  e.preventDefault();
  const source = draggingTrackId.value;
  const targetIndex = project.tracks.findIndex((track) => track.id === id);
  if (source && targetIndex >= 0) {
    moveTrackTo(source, targetIndex);
    ui.activeTrackId = source;
  }
  draggingTrackId.value = null;
  dropTrackId.value = null;
}

function onTrackDragEnd(): void {
  draggingTrackId.value = null;
  dropTrackId.value = null;
}

const addBtnText = computed(() => t("sidebar.addTrack"));
/** Tracks whose rename input was cancelled with Escape (skip the blur commit). */
const renameCancelled = new Set<string>();

function onRenameBlur(e: FocusEvent, id: string): void {
  const input = e.target as HTMLInputElement;
  if (renameCancelled.delete(id)) return;
  renameTrack(id, input.value);
}

function onRenameEsc(e: KeyboardEvent, id: string, name: string): void {
  const input = e.target as HTMLInputElement;
  renameCancelled.add(id);
  input.value = name;
  input.blur();
}

const glowAtSeen: Record<string, number> = {};
const glowOn = reactive<Record<string, boolean>>({});
const glowTimers: Record<string, number> = {};

function pulseHeaderGlow(
  id: string,
  ms = motionMs(BEAT_FX_DURATION_MS.laneGlow) + 10,
): void {
  glowOn[id] = true;
  const prev = glowTimers[id];
  if (prev) window.clearTimeout(prev);
  glowTimers[id] = window.setTimeout(() => {
    glowOn[id] = false;
    delete glowTimers[id];
  }, ms);
}

watch(
  () => ui.fxPulses.laneGlow,
  (pulses) => {
    const now = performance.now();
    for (const id of Object.keys(pulses)) {
      const pulse = pulses[id];
      const at = pulse?.at;
      if (at === undefined) continue;
      const ms = pulse?.dur ?? motionMs(BEAT_FX_DURATION_MS.laneGlow);
      if (glowAtSeen[id] === undefined) {
        glowAtSeen[id] = at;
        // The very first pulse after mount used to be swallowed by the
        // "prime the baseline" branch; pulse it while it is still fresh, but
        // don't replay old entries after a remount.
        if (now - at <= ms + 10) pulseHeaderGlow(id, ms + 10);
        continue;
      }
      if (at !== glowAtSeen[id]) {
        glowAtSeen[id] = at;
        pulseHeaderGlow(id, ms + 10);
      }
    }
  },
  { deep: true, immediate: true },
);

onBeforeUnmount(() => {
  for (const id of Object.keys(glowTimers)) {
    window.clearTimeout(glowTimers[id] as number);
  }
});
</script>

<template>
  <aside class="sidebar" :class="{ collapsed: ui.sidebarCollapsed }">
    <div class="corner" :style="{ height: RULER_H + 'px' }">
      <div class="corner-row">
        <span class="corner-text">{{ t("sidebar.tracks") }}</span>
        <span class="corner-btns" role="group">
          <button
            type="button"
            class="add-btn note-btn liquid-glass"
            :title="t('sidebar.addNote')"
            @click="onAddNote"
          >
            <StickyNote class="size-3.5" />
          </button>
          <GlisseMenu
            v-if="isGlass"
            v-model:open="addMenuOpen"
            @select="onPickAdd"
          >
            <template #trigger>
              <button
                type="button"
                class="add-btn liquid-glass"
                :class="{ on: addMenuOpen, 'liquid-tinted': addMenuOpen }"
                :aria-pressed="addMenuOpen"
                :title="addBtnText"
              >
                <Plus class="size-3.5" />
              </button>
            </template>
            <UiDropdownItem value="">{{
              t("sidebar.addBeatTrack")
            }}</UiDropdownItem>
            <UiDropdownSeparator v-if="typedAddItems.length" />
            <UiDropdownItem
              v-for="item in typedAddItems"
              :key="item.key"
              :value="item.key"
            >
              {{ item.label }}
            </UiDropdownItem>
          </GlisseMenu>
          <button
            v-else
            class="add-btn"
            :class="{ on: addMenuOpen }"
            :title="addBtnText"
            @click="toggleAddMenu"
          >
            <Plus class="size-3.5" />
          </button>
          <button
            type="button"
            class="add-btn collapse-btn liquid-glass"
            :title="
              ui.sidebarCollapsed
                ? t('sidebar.expandTracks')
                : t('sidebar.collapseTracks')
            "
            :aria-label="
              ui.sidebarCollapsed
                ? t('sidebar.expandTracks')
                : t('sidebar.collapseTracks')
            "
            :aria-expanded="!ui.sidebarCollapsed"
            @click="ui.sidebarCollapsed = !ui.sidebarCollapsed"
          >
            <ChevronRight v-if="ui.sidebarCollapsed" class="size-3.5" />
            <ChevronLeft v-else class="size-3.5" />
          </button>
        </span>
      </div>
      <div v-if="!isGlass && addMenuOpen" class="add-menu">
        <button class="add-item" @click="onPickAdd('')">
          {{ t("sidebar.addBeatTrack") }}
        </button>
        <div v-if="typedAddItems.length" class="add-sep" />
        <button
          v-for="item in typedAddItems"
          :key="item.key"
          class="add-item"
          @click="onPickAdd(item.key)"
        >
          {{ item.label }}
        </button>
      </div>
    </div>

    <div class="rows">
      <div
        class="scroll-inner"
        :style="{
          height: lanesTotalH() + 'px',
          transform: `translateY(${-view.y}px)`,
        }"
      >
        <!-- BPM 专用轨头 -->
        <div v-if="isBpmRowVisible" class="head bpm-row">
          <span class="accent accent-bpm" />
          <Timer class="h-icon bpm-ic" />
          <span class="t-body">
            <span class="t-name">{{ t("sidebar.bpmTrack") }}</span>
            <span class="t-sub num">
              {{ project.baseBpm.toFixed(1) }} BPM ·
              {{ t("sidebar.bpmTrackHint") }}
            </span>
          </span>
          <span class="h-count num">{{ project.bpmPoints.length }}</span>
          <button
            type="button"
            class="mini icon"
            :class="{ on: project.bpmLocked }"
            :title="t('sidebar.lockTip')"
            :aria-pressed="!!project.bpmLocked"
            @click="setBpmLocked(!project.bpmLocked)"
          >
            <Lock class="size-3" />
          </button>
        </div>

        <!-- 踩点轨头（虚拟滚动子集） -->
        <div
          v-for="row in markerRows"
          :key="row.track.id"
          class="head marker-row"
          :class="{
            active: row.track.id === activeTrackId,
            drop: row.track.id === dropTrackId,
          }"
          :style="{ top: BPM_LANE_H + row.i * MARKER_LANE_H + 'px' }"
          @pointerdown="clickTrack(row.track.id)"
          @dragover="onTrackDragOver($event, row.track.id)"
          @drop="onTrackDrop($event, row.track.id)"
        >
          <span
            class="drag-grip"
            draggable="true"
            :title="t('a11y.reorderTrack')"
            @pointerdown.stop
            @dragstart.stop="onTrackDragStart($event, row.track.id)"
            @dragend.stop="onTrackDragEnd"
          >
            <GripVertical class="size-3" />
          </span>
          <span class="accent" :style="{ background: row.track.color }" />
          <UiColorPicker
            class="color-pick"
            :model-value="row.track.color"
            :disabled="!!row.track.locked"
            :title="t('sidebar.changeColor')"
            @pointerdown.stop
            @update:model-value="(c: string) => colorTrack(row.track.id, c)"
          />
          <span class="t-body">
            <input
              class="t-name-input"
              :value="row.track.name"
              :placeholder="t('sidebar.trackName')"
              @pointerdown.stop
              @blur="(e: FocusEvent) => onRenameBlur(e, row.track.id)"
              @keyup.enter="
                (e: KeyboardEvent) => (e.target as HTMLInputElement).blur()
              "
              @keyup.esc="
                (e: KeyboardEvent) =>
                  onRenameEsc(e, row.track.id, row.track.name)
              "
            />
            <span class="t-sub num">
              <span :style="{ color: row.track.color }">{{ row.i + 1 }}</span>
              <span v-if="row.last" class="dot">·</span>
              <span v-if="row.last">{{ row.last }}</span>
            </span>
          </span>
          <span class="h-actions" role="group">
            <button
              type="button"
              class="mini icon"
              :class="{ on: row.track.locked }"
              :title="t('sidebar.lockTip')"
              :aria-label="t('a11y.lockTrack')"
              :aria-pressed="!!row.track.locked"
              @pointerdown.stop
              @click.stop="setTrackLocked(row.track.id, !row.track.locked)"
            >
              <Lock class="size-3" />
            </button>
            <button
              type="button"
              class="mini icon"
              :class="{ hide: row.track.hidden }"
              :title="t('sidebar.hideTip')"
              :aria-label="t('a11y.hideTrack')"
              :aria-pressed="!!row.track.hidden"
              @pointerdown.stop
              @click.stop="setTrackHidden(row.track.id, !row.track.hidden)"
            >
              <EyeOff v-if="row.track.hidden" class="size-3" />
              <Eye v-else class="size-3" />
            </button>
            <button
              type="button"
              class="mini danger"
              :disabled="project.tracks.length <= 1"
              :title="t('a11y.removeTrack')"
              :aria-label="t('a11y.removeTrack')"
              @pointerdown.stop
              @click.stop="onRemoveTrack(row.track)"
            >
              <X class="size-3" />
            </button>
          </span>
          <span
            v-if="
              settings.settings.beatFxMaster &&
              settings.settings.beatFx.laneGlow &&
              glowOn[row.track.id]
            "
            :key="'g' + (ui.fxPulses.laneGlow[row.track.id]?.at ?? 0)"
            class="row-glow"
            :style="{ background: row.track.color }"
          />
        </div>
      </div>
      <div v-if="project.tracks.length === 0" class="empty-tracks">
        {{ t("sidebar.noTracks") }}
      </div>
    </div>
  </aside>
</template>

<style scoped>
/* Theme-scoped styles: live glass block, then the preserved classic block. */
:where(html[data-bdg-theme="glass"]) .sidebar {
  width: var(--bdg-left-w);
  flex: none;
  height: 100%;
  display: flex;
  flex-direction: column;
  background: var(--bdg-bg-panel);
  border-right: 1px solid var(--bdg-border);
  overflow: hidden;
}
:where(html[data-bdg-theme="glass"]) .corner {
  position: relative;
  flex: none;
  display: flex;
  flex-direction: column;
  justify-content: center;
  padding: 0 var(--bdg-space);
  border-bottom: 1px solid var(--bdg-border);
  background: rgb(var(--bdg-neutral) / 0.04);
}
:where(html[data-bdg-theme="glass"]) .corner-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
}
:where(html[data-bdg-theme="glass"]) .corner-btns {
  /* 胶囊外壳/间距由 .lg-toolbar-group 提供（Glisse toolbar 1:1）。 */
  flex: none;
}
:where(html[data-bdg-theme="glass"]) .corner-btns .lg-toolbar-item > svg {
  width: 16px;
  height: 16px;
}
:where(html[data-bdg-theme="glass"]) .collapse-btn {
  color: var(--bdg-text-dim);
}
:where(html[data-bdg-theme="glass"]) .collapse-btn:hover {
  color: var(--bdg-text);
}
:where(html[data-bdg-theme="glass"]) .corner-text {
  font-size: var(--bdg-fs-11);
  color: var(--bdg-text-dim);
  text-transform: uppercase;
  letter-spacing: 0.08em;
}
:where(html[data-bdg-theme="glass"]) .add-btn {
  color: var(--bdg-accent);
}
:where(html[data-bdg-theme="glass"]) .add-btn:hover {
  color: var(--bdg-accent);
}
:where(html[data-bdg-theme="glass"]) .add-btn.on {
  color: var(--bdg-accent);
}
:where(html[data-bdg-theme="glass"]) .add-menu {
  position: absolute;
  top: calc(100% - 6px);
  left: var(--bdg-space);
  right: var(--bdg-space);
  z-index: var(--bdg-z-menu);
  background: var(--bdg-bg-raised);
  border: 1px solid var(--bdg-border);
  border-radius: var(--bdg-radius-lg);
  box-shadow: 0 10px 30px var(--bdg-shadow);
  padding: var(--bdg-space-tight);
  display: flex;
  flex-direction: column;
  max-height: 260px;
  overflow: auto;
}
:where(html[data-bdg-theme="glass"]) .add-item {
  text-align: left;
  border: none;
  background: transparent;
  color: var(--bdg-text);
  font-size: var(--bdg-fs-12);
  padding: var(--bdg-space-tight);
  border-radius: var(--bdg-radius, 8px);
  cursor: pointer;
  font-family: inherit;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
:where(html[data-bdg-theme="glass"]) .add-item:hover {
  background: rgb(var(--bdg-accent-rgb) / 0.16);
  color: var(--bdg-accent);
}
:where(html[data-bdg-theme="glass"]) .add-sep {
  flex: none;
  height: 1px;
  margin: var(--bdg-space-micro) 0;
  background: var(--bdg-border);
}
:where(html[data-bdg-theme="glass"]) .color-pick {
  width: var(--bdg-ctl-xs);
  height: var(--bdg-ctl-xs);
  flex: none;
}
:where(html[data-bdg-theme="glass"]) .rows {
  position: relative;
  flex: 1;
  min-height: 0;
  overflow: hidden;
}
:where(html[data-bdg-theme="glass"]) .scroll-inner {
  position: relative;
  width: 100%;
}
:where(html[data-bdg-theme="glass"]) .head {
  position: absolute;
  left: 0;
  right: 0;
  display: flex;
  align-items: center;
  gap: var(--bdg-space-tight);
  padding: 0 var(--bdg-space-tight);
  border-bottom: 1px solid var(--bdg-border);
  box-sizing: border-box;
}
:where(html[data-bdg-theme="glass"]) .bpm-row {
  top: 0;
  height: v-bind('BPM_LANE_H + "px"');
}
:where(html[data-bdg-theme="glass"]) .marker-row {
  height: v-bind('MARKER_LANE_H + "px"');
  cursor: default;
}
:where(html[data-bdg-theme="glass"]) .head:hover {
  background: rgb(var(--bdg-neutral) / 0.05);
}
:where(html[data-bdg-theme="glass"]) .head.active {
  background: rgb(var(--bdg-accent-rgb) / 0.12);
}
:where(html[data-bdg-theme="glass"]) .head.drop {
  background: rgb(var(--bdg-accent-rgb) / 0.16);
}
:where(html[data-bdg-theme="glass"]) .drag-grip {
  flex: none;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 14px;
  height: 100%;
  color: var(--bdg-text-faint);
  cursor: grab;
}
:where(html[data-bdg-theme="glass"]) .drag-grip:hover {
  color: var(--bdg-text);
}
:where(html[data-bdg-theme="glass"]) .drag-grip:active {
  cursor: grabbing;
}
:where(html[data-bdg-theme="glass"]) .accent {
  position: absolute;
  left: 0;
  top: 0;
  bottom: 0;
  width: 3px;
}
:where(html[data-bdg-theme="glass"]) .accent-bpm {
  background: var(--bdg-bpm);
}
:where(html[data-bdg-theme="glass"]) .h-icon {
  width: 24px;
  height: 24px;
  flex: none;
  border-radius: var(--bdg-radius, 8px);
  display: flex;
  align-items: center;
  justify-content: center;
  font-weight: 700;
  font-size: var(--bdg-fs-13);
}
:where(html[data-bdg-theme="glass"]) .bpm-ic {
  background: rgb(var(--bdg-bpm-rgb) / 0.16);
  color: var(--bdg-bpm);
}
:where(html[data-bdg-theme="glass"]) .t-body {
  flex: 1;
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 1px;
  justify-content: center;
  /* The lane height is a fixed constant; clip instead of bleeding into the
  neighbouring track when the Appearance text scale is cranked up. */
  overflow: hidden;
}
:where(html[data-bdg-theme="glass"]) .t-name,
:where(html[data-bdg-theme="glass"]) .t-name-input {
  font-size: var(--bdg-fs-12);
  font-weight: 700;
  line-height: 1.15;
}
:where(html[data-bdg-theme="glass"]) .t-name-input {
  background: transparent;
  border: 1px solid transparent;
  border-radius: var(--bdg-radius-sm);
  color: var(--bdg-text);
  font-family: inherit;
  padding: 0 2px;
  width: 100%;
}
:where(html[data-bdg-theme="glass"]) .t-name-input:hover,
:where(html[data-bdg-theme="glass"]) .t-name-input:focus {
  border-color: var(--bdg-border-strong);
  outline: none;
  background: rgb(var(--bdg-neutral) / 0.08);
}
:where(html[data-bdg-theme="glass"]) .t-sub {
  font-size: var(--bdg-fs-10);
  line-height: 1.1;
  color: var(--bdg-text-dim);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
  font-family: var(--bdg-font-mono);
}
:where(html[data-bdg-theme="glass"]) .dot {
  opacity: 0.5;
  margin: 0 2px;
}
:where(html[data-bdg-theme="glass"]) .h-count {
  flex: none;
  font-size: var(--bdg-fs-12);
  color: var(--bdg-text-dim);
}
:where(html[data-bdg-theme="glass"]) .h-actions {
  /* 轨道头操作区：紧凑工具栏胶囊（.lg-toolbar-group.is-compact）。 */
  flex: none;
}
:where(html[data-bdg-theme="glass"]) .h-actions .lg-toolbar-item {
  color: var(--bdg-text-dim);
}
:where(html[data-bdg-theme="glass"])
  .h-actions
  .lg-toolbar-item:hover:not(:disabled) {
  color: var(--bdg-text);
}
:where(html[data-bdg-theme="glass"])
  .h-actions
  .lg-toolbar-item.on:not(:disabled) {
  color: var(--bdg-amber);
  background-color: rgb(var(--bdg-amber-rgb) / 0.18);
}
:where(html[data-bdg-theme="glass"])
  .h-actions
  .lg-toolbar-item.is-hidden:not(:disabled) {
  opacity: 0.45;
}
:where(html[data-bdg-theme="glass"])
  .h-actions
  .lg-toolbar-item.danger:hover:not(:disabled) {
  color: var(--bdg-danger);
}
:where(html[data-bdg-theme="glass"]) .row-glow {
  position: absolute;
  inset: 0;
  pointer-events: none;
  opacity: 0;
  animation: row-glow-fade-7470a437 calc(0.1s * var(--bdg-menu-motion-scale, 1))
    ease-out forwards;
  border-radius: 0;
}
:where(html[data-bdg-theme="glass"]) .empty-tracks {
  position: absolute;
  inset: 0;
  display: flex;
  align-items: center;
  justify-content: center;
  color: var(--bdg-text-dim);
  font-size: var(--bdg-fs-12);
}
:where(html[data-bdg-theme="glass"]) .sidebar.collapsed {
  width: 56px;
  /* The add-track menu is wider than the rail; the rows container still clips
  the virtualised track list on its own. */
  overflow: visible;
}
:where(html[data-bdg-theme="glass"]) .sidebar.collapsed .corner {
  padding: 0 var(--bdg-space-micro);
}
:where(html[data-bdg-theme="glass"]) .sidebar.collapsed .corner-row {
  justify-content: center;
}
:where(html[data-bdg-theme="glass"]) .sidebar.collapsed .corner-text,
:where(html[data-bdg-theme="glass"]) .sidebar.collapsed .note-btn {
  display: none;
}
:where(html[data-bdg-theme="glass"]) .sidebar.collapsed .head {
  justify-content: center;
  gap: 0;
  padding: 0 var(--bdg-space-micro);
}
:where(html[data-bdg-theme="glass"]) .sidebar.collapsed .drag-grip,
:where(html[data-bdg-theme="glass"]) .sidebar.collapsed .t-body,
:where(html[data-bdg-theme="glass"]) .sidebar.collapsed .h-actions,
:where(html[data-bdg-theme="glass"]) .sidebar.collapsed .h-count,
:where(html[data-bdg-theme="glass"]) .sidebar.collapsed .h-icon {
  display: none;
}
:where(html[data-bdg-theme="glass"]) .sidebar.collapsed .bpm-row {
  justify-content: center;
}
:where(html[data-bdg-theme="glass"]) .sidebar.collapsed .bpm-row .h-icon {
  display: flex;
}
:where(html[data-bdg-theme="glass"]) .sidebar.collapsed .color-pick {
  width: 24px;
  height: 24px;
  pointer-events: none;
}
:where(html[data-bdg-theme="glass"]) .sidebar.collapsed .add-menu {
  left: var(--bdg-space-micro);
  right: auto;
  width: 224px;
}
:where(html[data-bdg-theme="glass"]) .sidebar.collapsed .empty-tracks {
  display: none;
}
@media (prefers-reduced-motion: reduce) {
  :where(html[data-bdg-theme="glass"]) .row-glow {
    animation: none;
  }
}
@keyframes row-glow-fade {
  from {
    opacity: 0.38;
  }
  to {
    opacity: 0;
  }
}
:where(html[data-bdg-theme="classic"]) .sidebar {
  width: var(--bdg-left-w);
  flex: none;
  height: 100%;
  display: flex;
  flex-direction: column;
  background: var(--bdg-bg-panel);
  border-right: 1px solid var(--bdg-border);
  overflow: hidden;
}
:where(html[data-bdg-theme="classic"]) .corner {
  position: relative;
  flex: none;
  display: flex;
  flex-direction: column;
  justify-content: center;
  padding: 0 var(--bdg-space);
  border-bottom: 1px solid var(--bdg-border);
  background: rgb(var(--bdg-neutral) / 0.04);
}
:where(html[data-bdg-theme="classic"]) .corner-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
}
:where(html[data-bdg-theme="classic"]) .corner-btns {
  display: inline-flex;
  align-items: center;
  gap: var(--bdg-space-micro);
}
:where(html[data-bdg-theme="classic"]) .collapse-btn {
  background: rgb(var(--bdg-neutral) / 0.12);
  color: var(--bdg-text-dim);
}
:where(html[data-bdg-theme="classic"]) .collapse-btn:hover {
  background: rgb(var(--bdg-neutral) / 0.22);
  color: var(--bdg-text);
}
:where(html[data-bdg-theme="classic"]) .corner-text {
  font-size: var(--bdg-fs-11);
  color: var(--bdg-text-dim);
  text-transform: uppercase;
  letter-spacing: 0.08em;
}
:where(html[data-bdg-theme="classic"]) .add-btn {
  border: none;
  background: rgb(var(--bdg-accent-rgb) / 0.14);
  color: var(--bdg-accent);
  width: 24px;
  height: 24px;
  border-radius: var(--bdg-radius, 8px);
  font-size: var(--bdg-fs-14);
  cursor: pointer;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  padding: 0;
  line-height: 1;
}
:where(html[data-bdg-theme="classic"]) .add-btn:hover {
  background: rgb(var(--bdg-accent-rgb) / 0.24);
}
:where(html[data-bdg-theme="classic"]) .add-btn.on {
  background: rgb(var(--bdg-accent-rgb) / 0.28);
}
:where(html[data-bdg-theme="classic"]) .add-menu {
  position: absolute;
  top: calc(100% - 6px);
  left: var(--bdg-space);
  right: var(--bdg-space);
  z-index: var(--bdg-z-menu);
  background: var(--bdg-bg-raised);
  border: 1px solid var(--bdg-border);
  border-radius: var(--bdg-radius-lg);
  box-shadow: 0 10px 30px var(--bdg-shadow);
  padding: var(--bdg-space-tight);
  display: flex;
  flex-direction: column;
  max-height: 260px;
  overflow: auto;
}
:where(html[data-bdg-theme="classic"]) .add-item {
  text-align: left;
  border: none;
  background: transparent;
  color: var(--bdg-text);
  font-size: var(--bdg-fs-12);
  padding: var(--bdg-space-tight);
  border-radius: var(--bdg-radius, 8px);
  cursor: pointer;
  font-family: inherit;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
:where(html[data-bdg-theme="classic"]) .add-item:hover {
  background: rgb(var(--bdg-accent-rgb) / 0.16);
  color: var(--bdg-accent);
}
:where(html[data-bdg-theme="classic"]) .add-sep {
  flex: none;
  height: 1px;
  margin: var(--bdg-space-micro) 0;
  background: var(--bdg-border);
}
:where(html[data-bdg-theme="classic"]) .color-pick {
  width: var(--bdg-ctl-xs);
  height: var(--bdg-ctl-xs);
  flex: none;
}
:where(html[data-bdg-theme="classic"]) .rows {
  position: relative;
  flex: 1;
  min-height: 0;
  overflow: hidden;
}
:where(html[data-bdg-theme="classic"]) .scroll-inner {
  position: relative;
  width: 100%;
}
:where(html[data-bdg-theme="classic"]) .head {
  position: absolute;
  left: 0;
  right: 0;
  display: flex;
  align-items: center;
  gap: var(--bdg-space-tight);
  padding: 0 var(--bdg-space-tight);
  border-bottom: 1px solid var(--bdg-border);
  box-sizing: border-box;
}
:where(html[data-bdg-theme="classic"]) .bpm-row {
  top: 0;
  height: v-bind('BPM_LANE_H + "px"');
}
:where(html[data-bdg-theme="classic"]) .marker-row {
  height: v-bind('MARKER_LANE_H + "px"');
  cursor: default;
}
:where(html[data-bdg-theme="classic"]) .head:hover {
  background: rgb(var(--bdg-neutral) / 0.05);
}
/* Active row: a surface tint only — no inset outline, so the row reads as a
   filled band instead of a boxed cell. */
:where(html[data-bdg-theme="classic"]) .head.active {
  background: rgb(var(--bdg-accent-rgb) / 0.12);
}
:where(html[data-bdg-theme="classic"]) .head.drop {
  background: rgb(var(--bdg-accent-rgb) / 0.16);
}
:where(html[data-bdg-theme="classic"]) .drag-grip {
  flex: none;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 14px;
  height: 100%;
  color: var(--bdg-text-faint);
  cursor: grab;
}
:where(html[data-bdg-theme="classic"]) .drag-grip:hover {
  color: var(--bdg-text);
}
:where(html[data-bdg-theme="classic"]) .drag-grip:active {
  cursor: grabbing;
}
:where(html[data-bdg-theme="classic"]) .accent {
  position: absolute;
  left: 0;
  top: 0;
  bottom: 0;
  width: 3px;
}
:where(html[data-bdg-theme="classic"]) .accent-bpm {
  background: var(--bdg-bpm);
}
:where(html[data-bdg-theme="classic"]) .h-icon {
  width: 24px;
  height: 24px;
  flex: none;
  border-radius: var(--bdg-radius, 8px);
  display: flex;
  align-items: center;
  justify-content: center;
  font-weight: 700;
  font-size: var(--bdg-fs-13);
}
:where(html[data-bdg-theme="classic"]) .bpm-ic {
  background: rgb(var(--bdg-bpm-rgb) / 0.16);
  color: var(--bdg-bpm);
}
:where(html[data-bdg-theme="classic"]) .t-body {
  flex: 1;
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 1px;
  justify-content: center;
  /* The lane height is a fixed constant; clip instead of bleeding into the
     neighbouring track when the Appearance text scale is cranked up. */
  overflow: hidden;
}
:where(html[data-bdg-theme="classic"]) .t-name,
:where(html[data-bdg-theme="classic"]) .t-name-input {
  font-size: var(--bdg-fs-12);
  font-weight: 700;
  line-height: 1.15;
}
:where(html[data-bdg-theme="classic"]) .t-name-input {
  background: transparent;
  border: 1px solid transparent;
  border-radius: var(--bdg-radius-sm);
  color: var(--bdg-text);
  font-family: inherit;
  padding: 0 2px;
  width: 100%;
}
:where(html[data-bdg-theme="classic"]) .t-name-input:hover,
:where(html[data-bdg-theme="classic"]) .t-name-input:focus {
  border-color: var(--bdg-border-strong);
  outline: none;
  background: rgb(var(--bdg-neutral) / 0.08);
}
:where(html[data-bdg-theme="classic"]) .t-sub {
  font-size: var(--bdg-fs-10);
  line-height: 1.1;
  color: var(--bdg-text-dim);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
  font-family: var(--bdg-font-mono);
}
:where(html[data-bdg-theme="classic"]) .dot {
  opacity: 0.5;
  margin: 0 2px;
}
:where(html[data-bdg-theme="classic"]) .h-count {
  flex: none;
  font-size: var(--bdg-fs-12);
  color: var(--bdg-text-dim);
}
:where(html[data-bdg-theme="classic"]) .h-actions {
  flex: none;
  display: flex;
  gap: var(--bdg-space-micro);
}
:where(html[data-bdg-theme="classic"]) .mini {
  width: 24px;
  height: 24px;
  border: none;
  background: transparent;
  color: var(--bdg-text-dim);
  border-radius: var(--bdg-radius-sm);
  font-size: var(--bdg-fs-9);
  cursor: pointer;
  padding: 0;
  line-height: 1;
  display: inline-flex;
  align-items: center;
  justify-content: center;
}
:where(html[data-bdg-theme="classic"]) .mini.icon {
  font-size: var(--bdg-fs-11);
}
:where(html[data-bdg-theme="classic"]) .mini:hover:not(:disabled) {
  background: rgb(var(--bdg-neutral) / 0.16);
  color: var(--bdg-text);
}
:where(html[data-bdg-theme="classic"]) .mini.on:not(:disabled) {
  color: var(--bdg-amber);
  background: rgb(var(--bdg-amber-rgb) / 0.12);
}
:where(html[data-bdg-theme="classic"]) .mini.hide:not(:disabled) {
  opacity: 0.45;
}
:where(html[data-bdg-theme="classic"]) .mini.danger:hover:not(:disabled) {
  color: var(--bdg-danger);
  background: rgb(var(--bdg-danger-rgb) / 0.14);
}
:where(html[data-bdg-theme="classic"]) .mini:disabled {
  opacity: var(--bdg-disabled-opacity);
  cursor: default;
}
:where(html[data-bdg-theme="classic"]) .row-glow {
  position: absolute;
  inset: 0;
  pointer-events: none;
  opacity: 0;
  animation: row-glow-fade calc(0.1s * var(--bdg-menu-motion-scale, 1)) ease-out
    forwards;
  border-radius: 0;
}
@keyframes row-glow-fade {
  from {
    opacity: 0.38;
  }
  to {
    opacity: 0;
  }
}
:where(html[data-bdg-theme="classic"]) .empty-tracks {
  position: absolute;
  inset: 0;
  display: flex;
  align-items: center;
  justify-content: center;
  color: var(--bdg-text-dim);
  font-size: var(--bdg-fs-12);
}
/* Collapsed rail: width is reclaimed for the timeline, but every track keeps a
   colour swatch and its active tint so navigation still works. */
:where(html[data-bdg-theme="classic"]) .sidebar.collapsed {
  width: 56px;
  /* The add-track menu is wider than the rail; the rows container still clips
     the virtualised track list on its own. */
  overflow: visible;
}
:where(html[data-bdg-theme="classic"]) .sidebar.collapsed .corner {
  padding: 0 var(--bdg-space-micro);
}
:where(html[data-bdg-theme="classic"]) .sidebar.collapsed .corner-row {
  justify-content: center;
}
:where(html[data-bdg-theme="classic"]) .sidebar.collapsed .corner-text,
:where(html[data-bdg-theme="classic"]) .sidebar.collapsed .note-btn {
  display: none;
}
:where(html[data-bdg-theme="classic"]) .sidebar.collapsed .head {
  justify-content: center;
  gap: 0;
  padding: 0 var(--bdg-space-micro);
}
:where(html[data-bdg-theme="classic"]) .sidebar.collapsed .drag-grip,
:where(html[data-bdg-theme="classic"]) .sidebar.collapsed .t-body,
:where(html[data-bdg-theme="classic"]) .sidebar.collapsed .h-actions,
:where(html[data-bdg-theme="classic"]) .sidebar.collapsed .h-count,
:where(html[data-bdg-theme="classic"]) .sidebar.collapsed .h-icon,
:where(html[data-bdg-theme="classic"]) .sidebar.collapsed .mini {
  display: none;
}
:where(html[data-bdg-theme="classic"]) .sidebar.collapsed .bpm-row {
  justify-content: center;
}
:where(html[data-bdg-theme="classic"]) .sidebar.collapsed .bpm-row .h-icon {
  display: flex;
}
/* The swatch still shows the track colour, but clicks fall through to the row
   so the collapsed rail selects tracks instead of opening the colour picker. */
:where(html[data-bdg-theme="classic"]) .sidebar.collapsed .color-pick {
  width: 24px;
  height: 24px;
  pointer-events: none;
}
:where(html[data-bdg-theme="classic"]) .sidebar.collapsed .add-menu {
  left: var(--bdg-space-micro);
  right: auto;
  width: 224px;
}
:where(html[data-bdg-theme="classic"]) .sidebar.collapsed .empty-tracks {
  display: none;
}
/* The per-row glow is purely decorative; skip it when motion is reduced. */
@media (prefers-reduced-motion: reduce) {
  :where(html[data-bdg-theme="classic"]) .row-glow {
    animation: none;
  }
}
</style>
