<script setup lang="ts">
import GlisseMenu from "./GlisseMenu.vue";
import UiDropdownMenu from "./UiDropdownMenu.vue";
import { isGlassTheme } from "../../theme-mode";

/**
 * Shared dropdown-menu boundary. Glass uses the Glisse morphing menu; classic
 * keeps the original reka-ui dropdown panel. Both expose the same `trigger`
 * slot, default item slot, `@select` event and optional `v-model:open`.
 */
withDefaults(defineProps<{ align?: "start" | "end" }>(), {
  align: "start",
});

const emit = defineEmits<{ select: [value: string] }>();
const open = defineModel<boolean>("open", { default: false });
const isGlass = isGlassTheme();
</script>

<template>
  <GlisseMenu
    v-if="isGlass"
    v-model:open="open"
    :align="align"
    @select="emit('select', $event)"
  >
    <template #trigger><slot name="trigger" /></template>
    <slot />
  </GlisseMenu>
  <UiDropdownMenu v-else v-model:open="open" @select="emit('select', $event)">
    <template #trigger><slot name="trigger" /></template>
    <slot />
  </UiDropdownMenu>
</template>
