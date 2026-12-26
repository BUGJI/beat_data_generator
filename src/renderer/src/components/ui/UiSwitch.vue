<script setup lang="ts">
import { computed } from "vue";
import { SwitchRoot, SwitchThumb } from "reka-ui";
import { isGlassTheme } from "../../theme-mode";

const props = withDefaults(
  defineProps<{
    /** Accessible name for the switch (required for screen readers). */
    label?: string;
    disabled?: boolean;
    size?: "sm" | "lg";
  }>(),
  { disabled: false, size: "sm" },
);

const model = defineModel<boolean>({ required: true });

/* Classic keeps the compact switch; glass uses the larger WebGL Toggle shell
   regardless of the classic call-site defaults. */
const isGlass = isGlassTheme();
const sizeCls = computed(() =>
  props.size === "lg" && isGlass
    ? {
        root: "h-7 w-16",
        thumb: "size-6 translate-x-0.5 data-[state=checked]:translate-x-[38px]",
      }
    : {
        root: "h-[var(--bdg-ctl-2xs)] w-8",
        thumb:
          "size-3.5 translate-x-0.5 data-[state=checked]:translate-x-[18px]",
      },
);
</script>

<template>
  <!-- 调用方按需挂 .liquid-switch，由 LiquidGlassLayer 的 WebGL Toggle 通道接管
       （拖拽弹簧物理）；DOM 轨道底色让位（glass-base.css 的 .liquid-native-ghost）。 -->
  <SwitchRoot
    v-model="model"
    :aria-label="label"
    :disabled="disabled"
    class="relative inline-flex shrink-0 cursor-pointer items-center rounded-full bg-fg/20 transition-colors disabled:cursor-default disabled:opacity-[var(--bdg-disabled-opacity)] data-[state=checked]:bg-accent"
    :class="sizeCls.root"
  >
    <SwitchThumb
      class="block rounded-full bg-white shadow transition-transform"
      :class="sizeCls.thumb"
    />
  </SwitchRoot>
</template>
