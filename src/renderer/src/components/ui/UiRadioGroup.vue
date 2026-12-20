<script setup lang="ts">
import { ref, type Component } from "vue";
import { RadioGroupItem, RadioGroupRoot } from "reka-ui";
import { isGlassTheme } from "../../theme-mode";

export interface RadioOption {
  value: string;
  label: string;
  icon?: Component;
}

const props = defineProps<{ options: RadioOption[]; disabled?: boolean }>();

const model = defineModel<string>({ required: true });
const isGlass = isGlassTheme();
const rootEl = ref<HTMLElement | null>(null);

defineOptions({ inheritAttrs: false });

function buttons(): HTMLButtonElement[] {
  return Array.from(
    rootEl.value?.querySelectorAll<HTMLButtonElement>(".liquid-tab-native") ??
      [],
  );
}

function selectAt(index: number): void {
  if (props.disabled) return;
  const btns = buttons();
  if (!btns.length) return;
  const next = ((index % btns.length) + btns.length) % btns.length;
  const option = props.options[next];
  const btn = btns[next];
  if (!option || !btn) return;
  btn.focus();
  if (model.value !== option.value) model.value = option.value;
}

function tabIndexFor(option: RadioOption): number {
  if (props.disabled) return -1;
  if (model.value === option.value) return 0;
  const anySelected = props.options.some((o) => o.value === model.value);
  return anySelected ? -1 : props.options[0]?.value === option.value ? 0 : -1;
}

/** Roving focus + arrow/Home/End navigation, matching native radio groups. */
function onKeydown(e: KeyboardEvent): void {
  if (props.disabled) return;
  const btns = buttons();
  if (!btns.length) return;
  const current = btns.indexOf(document.activeElement as HTMLButtonElement);
  const checked = btns.findIndex(
    (b) => b.getAttribute("aria-checked") === "true",
  );
  const base = current >= 0 ? current : Math.max(0, checked);
  let next: number;
  switch (e.key) {
    case "ArrowRight":
    case "ArrowDown":
      next = base + 1;
      break;
    case "ArrowLeft":
    case "ArrowUp":
      next = base - 1;
      break;
    case "Home":
      next = 0;
      break;
    case "End":
      next = btns.length - 1;
      break;
    default:
      return;
  }
  e.preventDefault();
  selectAt(next);
}
</script>

<template>
  <!-- Classic: reka-ui radio group (unchanged original behaviour). -->
  <RadioGroupRoot
    v-if="!isGlass"
    v-bind="$attrs"
    v-model="model"
    :disabled="disabled"
    class="inline-flex flex-wrap gap-0.5 rounded-ui border border-line bg-sunken p-0.5"
  >
    <RadioGroupItem
      v-for="o in options"
      :key="o.value"
      :value="o.value"
      class="relative cursor-pointer rounded-[4px] px-2.5 py-1 text-xs text-fg-dim transition-colors outline-none select-none data-[state=checked]:bg-accent data-[state=checked]:text-surface"
    >
      <span class="relative z-10">{{ o.label }}</span>
    </RadioGroupItem>
  </RadioGroupRoot>

  <!-- Glass: liquid-tabs + liquid-tab-native, drawn by LiquidGlassLayer's
       BottomTabs channel (thumb/glass via WebGL). Native buttons carry
       role=radio; data-label feeds the engine's label pass. -->
  <div
    v-else
    v-bind="$attrs"
    ref="rootEl"
    class="liquid-tabs"
    role="radiogroup"
    :aria-disabled="props.disabled || undefined"
    @keydown="onKeydown"
  >
    <button
      v-for="o in options"
      :key="o.value"
      type="button"
      class="liquid-tab-native"
      role="radio"
      :aria-checked="model === o.value ? 'true' : 'false'"
      :tabindex="tabIndexFor(o)"
      :data-value="o.value"
      :data-label="o.label"
      :disabled="disabled"
      @click="model = o.value"
    >
      <span v-if="o.icon" class="liquid-tab-native-icon">
        <component :is="o.icon" />
      </span>
      <span class="liquid-tab-native-label">{{ o.label }}</span>
    </button>
  </div>
</template>
