<script setup lang="ts">
import { isGlassTheme } from "../../theme-mode";

/**
 * 图标按钮。液态玻璃模式下走液态玻璃（LiquidGlassLayer 扫描 .liquid-glass）：
 * DOM 只留布局与命中，玻璃本体由 WebGL 画布绘制 —— 与参考
 * components.js 的 LiquidButton 同一套。bare 也保留玻璃壳，并在激活时
 * 使用蓝色 tinted 材质（快捷栏/播放键的按下态）。原版模式保留原生底色。
 */
withDefaults(
  defineProps<{
    title?: string;
    /** Highlights the button as engaged (accent fill + glow). */
    active?: boolean;
    /** Maps to aria-pressed; omit for actions that are not toggles. */
    pressed?: boolean;
    disabled?: boolean;
    /** Optional visible text rendered to the right of the icon. */
    label?: string;
    /** 放进 .lg-toolbar-group：组内透明 item，玻璃由组提供。 */
    bare?: boolean;
  }>(),
  { active: false, disabled: false, bare: false },
);

const isGlass = isGlassTheme();
</script>

<template>
  <button
    type="button"
    class="icon-btn"
    :class="[
      {
        'liquid-glass': isGlass,
        on: active,
        'liquid-on': isGlass && active && !bare,
        'liquid-tinted': isGlass && active && bare,
        'has-label': !!label,
      },
    ]"
    :title="title"
    :aria-label="title"
    :aria-pressed="pressed"
    :disabled="disabled"
  >
    <slot />
    <span v-if="label" class="icon-btn-label">{{ label }}</span>
  </button>
</template>

<style scoped>
.icon-btn {
  width: var(--bdg-ctl-md);
  height: var(--bdg-ctl-md);
  border-radius: var(--bdg-radius, 8px);
  border: none;
  background: rgb(var(--bdg-neutral) / 0.08);
  color: var(--bdg-text-dim);
  cursor: pointer;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  padding: 0;
  font-family: inherit;
  transition:
    background-color 0.12s ease,
    color 0.12s ease;
}
/* Engaged state: accent tint fill only — no outline, no glow. */
.icon-btn.on {
  color: var(--bdg-accent);
  background: rgb(var(--bdg-accent-rgb) / 0.16);
}
.icon-btn:disabled {
  opacity: var(--bdg-disabled-opacity);
  cursor: default;
}
.icon-btn:hover:not(:disabled) {
  background: rgb(var(--bdg-neutral) / 0.16);
  color: var(--bdg-text);
}
.icon-btn.on:hover:not(:disabled) {
  background: rgb(var(--bdg-accent-rgb) / 0.22);
  color: var(--bdg-accent);
}
/* With a visible label the button grows past the icon square and keeps the
   icon and text on one line. */
.icon-btn.has-label {
  width: auto;
  min-width: var(--bdg-ctl-md);
  padding: 0 var(--bdg-space-tight);
  gap: var(--bdg-space-micro);
}
.icon-btn-label {
  font-size: var(--bdg-fs-11);
  line-height: 1;
  white-space: nowrap;
}
</style>
