<script setup lang="ts">
import { ref, type Component } from "vue";

export interface RadioOption {
  value: string;
  label: string;
  icon?: Component;
}

const props = defineProps<{ options: RadioOption[]; disabled?: boolean }>();

const model = defineModel<string>({ required: true });
const rootEl = ref<HTMLElement | null>(null);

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
  <!-- liquid-tabs + liquid-tab-native：LiquidGlassLayer 的 BottomTabs 通道接管，
       thumb 滑块/玻璃由 WebGL 绘制（参考 BottomTabs 页 1:1）。
       原生按钮直接承载 role=radio，data-label 供引擎绘制标签层。 -->
  <div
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
