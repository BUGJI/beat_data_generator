<script setup lang="ts">
import type { Component } from "vue";

export interface RadioOption {
  value: string;
  label: string;
  icon?: Component;
}

const props = defineProps<{ options: RadioOption[]; disabled?: boolean }>();

const model = defineModel<string>({ required: true });
</script>

<template>
  <!-- liquid-tabs + liquid-tab-native：LiquidGlassLayer 的 BottomTabs 通道接管，
       thumb 滑块/玻璃由 WebGL 绘制（参考 BottomTabs 页 1:1）。
       原生按钮直接承载 role=radio，data-label 供引擎绘制标签层。 -->
  <div
    class="liquid-tabs"
    role="radiogroup"
    :aria-disabled="props.disabled || undefined"
  >
    <button
      v-for="o in options"
      :key="o.value"
      type="button"
      class="liquid-tab-native"
      role="radio"
      :aria-checked="model === o.value ? 'true' : 'false'"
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
