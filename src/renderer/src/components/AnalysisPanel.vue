<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from "vue";
import { useI18n } from "vue-i18n";
import { X } from "@lucide/vue";
import {
  analysis,
  applyDetectedBpm,
  generateBeatMarkers,
  analyzeCurrent,
  startLiveBpm,
  stopLiveBpm,
} from "../analysis";
import { useTransportStore } from "../stores/transport";
import { useSettingsStore } from "../stores/settings";
import { useUiStore } from "../stores/ui";
import { play, setLoopFromDetection } from "../services/playback";
import UiButton from "./ui/UiButton.vue";

const { t } = useI18n();
const transport = useTransportStore();
const settings = useSettingsStore();
const ui = useUiStore();

const canvas = ref<HTMLCanvasElement | null>(null);
let cw = 0;
let ch = 0;

// ---- draggable window (position remembered in the session ui store) ----
const winEl = ref<HTMLElement | null>(null);
const pos = ref<{ x: number; y: number } | null>(ui.analysisPos);
const winStyle = computed<Record<string, string> | undefined>(() =>
  pos.value ? { left: `${pos.value.x}px`, top: `${pos.value.y}px` } : undefined,
);
let dragGrab: { dx: number; dy: number } | null = null;

function clampPos(x: number, y: number): { x: number; y: number } {
  const el = winEl.value;
  const w = el?.offsetWidth ?? 360;
  const h = el?.offsetHeight ?? 200;
  const vw = window.innerWidth || 1280;
  const vh = window.innerHeight || 800;
  return {
    x: Math.min(Math.max(0, x), Math.max(0, vw - w)),
    y: Math.min(Math.max(0, y), Math.max(0, vh - h)),
  };
}

function startDrag(e: PointerEvent): void {
  if (e.button !== 0) return;
  if ((e.target as HTMLElement).closest("button")) return;
  const el = winEl.value;
  if (!el) return;
  const rect = el.getBoundingClientRect();
  dragGrab = { dx: e.clientX - rect.left, dy: e.clientY - rect.top };
  window.addEventListener("pointermove", onDragMove);
  window.addEventListener("pointerup", endDrag);
  e.preventDefault();
}

function onDragMove(e: PointerEvent): void {
  if (!dragGrab) return;
  pos.value = clampPos(e.clientX - dragGrab.dx, e.clientY - dragGrab.dy);
}

function endDrag(): void {
  if (!dragGrab) return;
  dragGrab = null;
  window.removeEventListener("pointermove", onDragMove);
  window.removeEventListener("pointerup", endDrag);
  ui.analysisPos = pos.value;
}

function fmtSec(s: number | null): string {
  if (s === null || !Number.isFinite(s)) return "--";
  const m = Math.floor(s / 60);
  const sec = (s % 60).toFixed(2);
  return `${m}:${sec.padStart(5, "0")}`;
}

const detected = computed(() =>
  analysis.bpm ? analysis.bpm.toFixed(1) : "--",
);
const live = computed(() =>
  analysis.liveBpm ? analysis.liveBpm.toFixed(1) : "--",
);
const hasAudio = computed(() => transport.hasAudio);
const showSpectrum = computed(
  () => settings.settings.audioSpectrum && !!analysis.spectrum,
);
const loopText = computed(() => {
  if (analysis.loopStart === null || analysis.loopEnd === null)
    return t("settings.audio.loopNone");
  const conf =
    analysis.loopConfidence === null
      ? ""
      : ` · ${t("settings.audio.confidence")} ${(
          analysis.loopConfidence * 100
        ).toFixed(0)}%`;
  return `${fmtSec(analysis.loopStart)} → ${fmtSec(analysis.loopEnd)}${conf}`;
});

let colors: string[] = [];
function buildRamp(): string[] {
  const stops: Array<[number, [number, number, number]]> = [
    [0, [13, 17, 24]],
    [0.25, [15, 55, 106]],
    [0.5, [16, 141, 200]],
    [0.75, [56, 189, 248]],
    [1, [240, 249, 255]],
  ];
  const out: string[] = [];
  for (let i = 0; i < 96; i++) {
    const x = i / 95;
    let lo = stops[0]!;
    let hi = stops[stops.length - 1]!;
    for (let s = 0; s < stops.length - 1; s++) {
      if (x >= stops[s]![0] && x <= stops[s + 1]![0]) {
        lo = stops[s]!;
        hi = stops[s + 1]!;
        break;
      }
    }
    const f = (x - lo[0]) / (hi[0] - lo[0] || 1);
    const rgb: number[] = lo[1].map((c, k) =>
      Math.round(c + (hi[1][k] - c) * Math.max(0, Math.min(1, f))),
    );
    out.push(`rgb(${rgb.join(",")})`);
  }
  return out;
}

function drawSpectrum(): void {
  const el = canvas.value;
  const mel = analysis.spectrum;
  if (!el || !mel || mel.length === 0) return;
  const ctx = el.getContext("2d");
  if (!ctx) return;
  if (colors.length === 0) colors = buildRamp();
  const w = el.clientWidth || 300;
  const h = el.clientHeight || 160;
  if (w !== cw || h !== ch) {
    cw = w;
    ch = h;
    el.width = w;
    el.height = h;
  }
  const nMels = mel.length;
  const nFrames = mel[0]?.length ?? 0;
  if (nFrames === 0) {
    ctx.clearRect(0, 0, w, h);
    return;
  }
  const img = ctx.createImageData(w, h);
  // downsample columns/rows to canvas resolution
  for (let px = 0; px < w; px++) {
    const fi = Math.floor((px / w) * nFrames);
    for (let py = 0; py < h; py++) {
      const ri = Math.floor((1 - py / h) * (nMels - 1));
      const v = mel[ri]?.[fi] ?? 0;
      const db = 20 * Math.log10(v + 1e-6);
      const norm = Math.max(0, Math.min(1, (db + 80) / 90));
      const ci = Math.min(95, Math.floor(norm * 96));
      const [r, g, b] = colors[ci]!.match(/\d+/g)!.map((x) => Number(x));
      const idx = (py * w + px) * 4;
      img.data[idx] = r;
      img.data[idx + 1] = g;
      img.data[idx + 2] = b;
      img.data[idx + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);
}

async function onReanalyze(): Promise<void> {
  await analyzeCurrent();
}

function onGenerateBeats(): void {
  generateBeatMarkers();
}

function onApplyBpm(): void {
  applyDetectedBpm();
}

function onUseLoop(): void {
  setLoopFromDetection(analysis.loopStart, analysis.loopEnd);
  if (!transport.playing) play();
}

function close(): void {
  ui.analysisOpen = false;
}

watch(
  () => [showSpectrum.value, analysis.spectrumKey] as const,
  () => {
    if (showSpectrum.value) drawSpectrum();
  },
);

function onResize(): void {
  if (showSpectrum.value) drawSpectrum();
  if (pos.value) pos.value = clampPos(pos.value.x, pos.value.y);
}

function onKeydown(e: KeyboardEvent): void {
  // Escape dismisses the panel, but never steal it from the settings dialog.
  if (e.key === "Escape" && ui.analysisOpen && !settings.settingsOpen) close();
}

onMounted(() => {
  startLiveBpm();
  window.addEventListener("resize", onResize);
  window.addEventListener("keydown", onKeydown);
});
onBeforeUnmount(() => {
  stopLiveBpm();
  window.removeEventListener("resize", onResize);
  window.removeEventListener("keydown", onKeydown);
  window.removeEventListener("pointermove", onDragMove);
  window.removeEventListener("pointerup", endDrag);
});
</script>

<template>
  <teleport to="body">
    <div v-if="ui.analysisOpen" class="ana-mask">
      <div
        ref="winEl"
        class="ana-win"
        :class="{ positioned: !!pos }"
        :style="winStyle"
        role="dialog"
        :aria-label="t('settings.cats.audio')"
      >
        <header class="ana-head" @pointerdown="startDrag">
          <span class="ana-title">{{ t("settings.cats.audio") }}</span>
          <button
            class="ana-x"
            :title="t('a11y.close')"
            :aria-label="t('a11y.close')"
            @click="close"
          >
            <X class="size-3.5" />
          </button>
        </header>

        <div v-if="!hasAudio" class="ana-empty">
          {{ t("settings.audio.noAudio") }}
        </div>

        <div v-else class="ana-body">
          <div class="ana-row">
            <span class="ana-label">{{ t("settings.audio.detectedBpm") }}</span>
            <span class="ana-value num">{{ detected }}</span>
            <UiButton size="sm" :disabled="!analysis.bpm" @click="onApplyBpm">
              {{ t("settings.audio.applyBpm") }}
            </UiButton>
          </div>

          <div class="ana-row">
            <span class="ana-label">{{
              t("settings.audio.liveBpmTitle")
            }}</span>
            <span class="ana-value num live">{{ live }}</span>
          </div>

          <div class="ana-row">
            <span class="ana-label">{{ t("settings.audio.loopTitle") }}</span>
            <span class="ana-value num">{{ loopText }}</span>
            <UiButton
              size="sm"
              :disabled="
                analysis.loopStart === null || analysis.loopEnd === null
              "
              @click="onUseLoop"
            >
              {{ t("settings.audio.useLoop") }}
            </UiButton>
          </div>

          <div class="ana-actions">
            <UiButton
              size="sm"
              :loading="analysis.analyzing"
              @click="onReanalyze"
            >
              {{ t("settings.audio.reanalyze") }}
            </UiButton>
            <UiButton
              size="sm"
              :disabled="!analysis.beats.length"
              @click="onGenerateBeats"
            >
              {{ t("settings.audio.genBeats") }}
            </UiButton>
          </div>

          <div class="ana-spectrum">
            <div class="ana-sub">{{ t("settings.audio.spectrumTitle") }}</div>
            <canvas v-if="showSpectrum" ref="canvas" class="ana-canvas" />
            <div v-else class="ana-spectrum-empty">
              {{ t("settings.audio.spectrumHint") }}
            </div>
          </div>
        </div>
      </div>
    </div>
  </teleport>
</template>

<style scoped>
.ana-mask {
  position: fixed;
  inset: 0;
  z-index: var(--bdg-z-panel-raised);
  display: flex;
  align-items: flex-start;
  justify-content: flex-end;
  padding: calc(var(--bdg-toolbar-h) + var(--bdg-space-tight)) var(--bdg-space)
    var(--bdg-space);
  pointer-events: none;
}
.ana-win {
  position: fixed;
  top: calc(var(--bdg-toolbar-h) + var(--bdg-space-tight));
  right: var(--bdg-space);
  pointer-events: auto;
  width: 360px;
  max-width: 92vw;
  background: var(--bdg-bg-panel);
  border: 1px solid var(--bdg-border-strong);
  border-radius: var(--bdg-radius-xl);
  box-shadow: 0 14px 44px var(--bdg-shadow);
  overflow: hidden;
  display: flex;
  flex-direction: column;
}
.ana-win.positioned {
  right: auto;
}
.ana-head {
  flex: none;
  display: flex;
  align-items: center;
  padding: var(--bdg-space-tight) var(--bdg-space);
  border-bottom: 1px solid var(--bdg-border);
  cursor: move;
  user-select: none;
  touch-action: none;
}
.ana-title {
  font-weight: 600;
  font-size: var(--bdg-fs-13);
  letter-spacing: -0.01em;
}
.ana-x {
  margin-left: auto;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: var(--bdg-ctl-sm);
  height: var(--bdg-ctl-sm);
  background: none;
  border: none;
  border-radius: var(--bdg-radius, 8px);
  color: var(--bdg-text-dim);
  cursor: pointer;
}
.ana-x:hover {
  background: rgb(var(--bdg-neutral) / 0.12);
  color: var(--bdg-text);
}
.ana-empty {
  padding: var(--bdg-space-lg);
  color: var(--bdg-text-dim);
  font-size: var(--bdg-fs-12);
}
.ana-body {
  padding: var(--bdg-space);
  max-height: 70vh;
  overflow: auto;
}
.ana-row {
  display: flex;
  align-items: center;
  gap: var(--bdg-space-tight);
  padding: var(--bdg-space-tight) 0;
  border-bottom: 1px solid var(--bdg-border);
}
.ana-label {
  flex: 1;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  font-size: var(--bdg-fs-12);
  color: var(--bdg-text-dim);
}
.ana-value {
  font-size: var(--bdg-fs-13);
  font-weight: 700;
  min-width: 76px;
  max-width: 62%;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  text-align: right;
}
.ana-value.live {
  color: var(--bdg-accent);
}
.ana-actions {
  display: flex;
  gap: var(--bdg-space-tight);
  margin: var(--bdg-space-tight) 0 var(--bdg-space);
}
/* A sunken surface inside the window, not a second bordered box. */
.ana-spectrum {
  border-radius: var(--bdg-radius-md);
  background: rgb(var(--bdg-neutral) / 0.04);
  overflow: hidden;
}
.ana-sub {
  font-size: var(--bdg-fs-11);
  color: var(--bdg-text-dim);
  padding: var(--bdg-space-tight);
  border-bottom: 1px solid var(--bdg-border);
}
.ana-canvas {
  display: block;
  width: 100%;
  height: 168px;
}
.ana-spectrum-empty {
  padding: var(--bdg-space);
  font-size: var(--bdg-fs-12);
  color: var(--bdg-text-dim);
}
</style>
