<script setup lang="ts">
import { computed } from "vue";
import { SliderRange, SliderRoot, SliderThumb, SliderTrack } from "reka-ui";

const props = withDefaults(
  defineProps<{
    min?: number;
    max?: number;
    step?: number;
    /** Accessible name for the thumb (reka renders it as role="slider"). */
    label?: string;
  }>(),
  {
    min: 0,
    max: 100,
    step: 1,
  },
);

const model = defineModel<number>({ required: true });
const emit = defineEmits<{ commit: [value: number] }>();

// reka-ui models the slider as an array (multi-thumb); adapt to a scalar.
const value = computed<number[]>({
  get: () => [model.value],
  set: (v) => {
    const n = v[0];
    if (typeof n === "number") model.value = n;
  },
});

/** Fires at the end of a drag / keyboard interaction (reka's `valueCommit`). */
function onValueCommit(v: number[]): void {
  const n = v[0];
  if (typeof n === "number") emit("commit", n);
}

/** 引擎的 lg-value / lg-commit 可能带出更长的浮点尾数，吸附到 step 再落值。 */
function normalizeGlassValue(raw: unknown): number | null {
  if (typeof raw !== "number" || !Number.isFinite(raw)) return null;
  const minV = typeof props.min === "number" ? props.min : 0;
  const maxV = typeof props.max === "number" ? props.max : Infinity;
  const step =
    typeof props.step === "number" && props.step > 0 ? props.step : 1;
  let v = Math.min(maxV, Math.max(minV, raw));
  v = Math.round((v - minV) / step) * step + minV;
  const ss = String(step);
  const dec = ss.includes(".")
    ? Math.min(6, ss.length - ss.indexOf(".") - 1)
    : 0;
  return Number(v.toFixed(dec));
}

function onGlassValue(e: Event): void {
  const v = normalizeGlassValue((e as CustomEvent).detail);
  if (v !== null) model.value = v;
}

function onGlassCommit(e: Event): void {
  const v = normalizeGlassValue((e as CustomEvent).detail);
  if (v !== null) emit("commit", v);
}
</script>

<template>
  <SliderRoot
    v-model="value"
    :min="min"
    :max="max"
    :step="step"
    class="relative flex h-5 flex-1 cursor-pointer touch-none items-center select-none liquid-slider"
    @value-commit="onValueCommit"
    @lg-value="onGlassValue"
    @lg-commit="onGlassCommit"
  >
    <SliderTrack class="relative h-1 grow rounded-full bg-fg/20">
      <SliderRange class="absolute h-full rounded-full bg-accent" />
    </SliderTrack>
    <SliderThumb
      :aria-label="label"
      class="block size-3.5 rounded-full bg-accent shadow outline-none focus-visible:ring-2 focus-visible:ring-accent/50"
    />
  </SliderRoot>
</template>
