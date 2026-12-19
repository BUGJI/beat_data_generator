<script setup lang="ts">
import { LoaderCircle } from "@lucide/vue";

/**
 * 全站按钮。默认由液态玻璃层接管（LiquidGlassLayer 扫描 class 里的
 * liquid-* 标记）：DOM 只留布局与命中，玻璃本体 + 按压高光由 WebGL 画布绘制，
 * 与参考实现 web/js/components.js 的 LiquidButton 一致。
 *
 * 变体到玻璃材质的映射（对应参考页 Buttons 那四颗）：
 *   ghost  → 透明 Liquid Button（无 tint、无 surface，纯玻璃折射）
 *   soft   → Surface Liquid Button（白色低透明度 surface）
 *   solid  → Tinted Liquid Button（accent 蓝色 tint，0.75 alpha + Hue 混色）
 *   danger → Tinted Liquid Button（红色 tint）
 */
withDefaults(
  defineProps<{
    variant?: "ghost" | "soft" | "solid" | "danger";
    size?: "sm" | "md";
    disabled?: boolean;
    loading?: boolean;
    /** 设为 false 时不走液态玻璃（保留原生底色的普通按钮）。 */
    liquid?: boolean;
    /** 放进 .lg-toolbar-group：组内透明 item（28px 高），玻璃由组提供。 */
    bare?: boolean;
  }>(),
  /* 默认尺寸必须保持 md（原版），改成 sm 会把没写 size 的调用点整体缩矮一档。 */
  {
    variant: "ghost",
    size: "md",
    disabled: false,
    loading: false,
    liquid: true,
    bare: false,
  },
);

const LIQUID_CLASS: Record<string, string> = {
  ghost: "liquid-glass",
  /* soft 原本是 accent/15 的薄填充，不是实心按钮 —— 玻璃侧对应「淡 tint」档，
   * 不能让 28px 的小按钮铺满 0.75 的 accent。 */
  soft: "liquid-glass liquid-tinted-soft",
  solid: "liquid-tinted",
  danger: "liquid-tinted liquid-btn-danger",
};
</script>

<template>
  <button
    type="button"
    :disabled="disabled || loading"
    class="inline-flex items-center justify-center gap-1 rounded-ui font-medium transition-colors disabled:cursor-default disabled:opacity-[var(--bdg-disabled-opacity)]"
    :class="[
      bare
        ? 'lg-toolbar-item'
        : size === 'sm'
          ? 'h-[var(--bdg-ctl-md)] px-2 text-xs'
          : 'h-[var(--bdg-ctl-lg)] px-4 text-[length:var(--bdg-fs-13)]',
      !bare && liquid ? LIQUID_CLASS[variant] : '',
      /* 玻璃底上的文字色：solid / danger 的 tint 底偏亮，用白字；其余仍是 text-fg。
       * 不给这一步，solid 按钮会保留 text-fg（浅灰）压在 accent 玻璃上 ——
       * 灰字配蓝底，对比度掉到 2:1 左右，按钮文字看着像半透明的。 */
      !bare && liquid && (variant === 'solid' || variant === 'danger')
        ? 'text-white'
        : 'text-fg',
      bare && variant === 'solid' && 'text-accent',
      !bare &&
        !liquid &&
        variant === 'solid' &&
        'bg-accent text-surface hover:brightness-110',
      !bare &&
        !liquid &&
        variant === 'soft' &&
        'bg-accent/15 text-accent hover:bg-accent/25',
      !bare &&
        !liquid &&
        variant === 'danger' &&
        'bg-danger/15 text-danger hover:bg-danger/25',
      !bare && !liquid && variant === 'ghost' && 'hover:bg-fg/10',
    ]"
  >
    <LoaderCircle v-if="loading" class="size-3.5 animate-spin" />
    <slot />
  </button>
</template>
