<script setup lang="ts">
import { computed, ref } from "vue";
import { setNumber, setRadio, setSwitch, type FieldControl } from "./types";
import UiNumberInput from "../ui/UiNumberInput.vue";
import UiRadioGroup from "../ui/UiRadioGroup.vue";
import UiSlider from "../ui/UiSlider.vue";
import UiSwitch from "../ui/UiSwitch.vue";

const props = defineProps<{
  label: string;
  desc?: string;
  /** Translated unit label rendered next to a `number` control with `unitKey`. */
  unit?: string;
  col?: boolean;
  showIf?: () => boolean;
  control: FieldControl;
}>();

// A slider only writes to the store on release; while dragging it keeps a local
// draft so pointermove never churns the global settings store (the same pattern
// the theme tokens and the UI-zoom slider use). A control can opt into live
// feedback by supplying `preview`.
const sliderDraft = ref<number | null>(null);

const sliderValue = computed(
  () =>
    sliderDraft.value ??
    (props.control.type === "slider" ? props.control.get() : 0),
);

function onSliderInput(v: number): void {
  sliderDraft.value = v;
  if (props.control.type === "slider") props.control.preview?.(v);
}
function onSliderCommit(v: number): void {
  if (props.control.type === "slider") props.control.set(v);
  sliderDraft.value = null;
}
</script>

<template>
  <div v-if="!showIf || showIf()" class="field-row" :class="{ col: col }">
    <div class="field-info">
      <span class="field-name">{{ label }}</span>
      <span v-if="desc" class="field-desc">{{ desc }}</span>
    </div>

    <div v-if="control.type === 'switch'" class="radio-cell switch-cell">
      <UiSwitch
        :model-value="control.get()"
        :disabled="control.disabled?.() ?? false"
        :aria-label="label"
        size="lg"
        class="liquid-switch"
        @update:model-value="(v: boolean) => setSwitch(control, v)"
      />
      <span v-if="control.hint?.()" class="field-hint">{{
        control.hint()
      }}</span>
    </div>
    <div v-else-if="control.type === 'radio'" class="radio-cell">
      <UiRadioGroup
        :model-value="control.get()"
        :options="control.options()"
        :aria-label="label"
        @update:model-value="(v: string) => setRadio(control, v)"
      />
      <span v-if="control.hint" class="field-hint">{{ control.hint() }}</span>
    </div>
    <div
      v-else-if="control.type === 'number' && control.presets"
      class="radio-cell"
    >
      <div class="pct-row">
        <UiNumberInput
          :model-value="control.get()"
          :min="control.min?.()"
          :max="control.max?.()"
          :step="control.step"
          :label="label"
          class="decimals-input"
          @update:model-value="(v: number) => setNumber(control, v)"
        />
        <span v-if="unit" class="muted">{{ unit }}</span>
      </div>
      <div class="preset-chips">
        <button
          v-for="preset in control.presets()"
          :key="preset.label"
          type="button"
          class="preset-chip"
          :class="{ active: control.get() === preset.value }"
          @click="setNumber(control, preset.value)"
        >
          {{ preset.label }}
        </button>
      </div>
    </div>
    <UiNumberInput
      v-else-if="control.type === 'number' && !control.unitKey"
      :model-value="control.get()"
      :min="control.min?.()"
      :max="control.max?.()"
      :step="control.step"
      :label="label"
      class="decimals-input"
      @update:model-value="(v: number) => setNumber(control, v)"
    />
    <div v-else-if="control.type === 'number'" class="pct-row">
      <UiNumberInput
        :model-value="control.get()"
        :min="control.min?.()"
        :max="control.max?.()"
        :step="control.step"
        :label="label"
        class="decimals-input"
        @update:model-value="(v: number) => setNumber(control, v)"
      />
      <span class="muted">{{ unit }}</span>
    </div>
    <div v-else-if="control.type === 'slider'" class="pct-row">
      <UiSlider
        :model-value="sliderValue"
        :min="control.min"
        :max="control.max"
        :step="control.step"
        :label="label"
        class="pct-slider"
        @update:model-value="onSliderInput"
        @commit="onSliderCommit"
      />
      <span class="num pct-value">{{ sliderValue }}{{ control.suffix }}</span>
    </div>
  </div>
</template>
