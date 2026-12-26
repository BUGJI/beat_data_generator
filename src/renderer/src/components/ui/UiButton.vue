<script setup lang="ts">
import { computed } from "vue";
import { LoaderCircle } from "@lucide/vue";
import { isGlassTheme } from "../../theme-mode";

/**
 * 全站按钮。液态玻璃模式下由 LiquidGlassLayer 扫描 class 里的 liquid-* 标记
 * 接管：DOM 只留布局与命中，玻璃本体 + 按压高光由 WebGL 画布绘制。
 * 原版模式保留原有的填充 / 悬停样式。
 *
 * 变体到玻璃材质的映射（对应参考页 Buttons 那四颗）：
 *   ghost  → 透明 Liquid Button（无 tint、无 surface，纯玻璃折射）
 *   soft   → Surface Liquid Button（白色低透明度 surface）
 *   solid  → Tinted Liquid Button（accent 蓝色 tint，0.75 alpha + Hue 混色）
 *   danger → Tinted Liquid Button（红色 tint）
 */
const props = withDefaults(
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

const isGlass = isGlassTheme();

const LIQUID_CLASS: Record<string, string> = {
  ghost: "liquid-glass",
  /* soft 原本是 accent/15 的薄填充，不是实心按钮 —— 玻璃侧对应「淡 tint」档，
   * 不能让 28px 的小按钮铺满 0.75 的 accent。 */
  soft: "liquid-glass liquid-tinted-soft",
  solid: "liquid-tinted",
  danger: "liquid-tinted liquid-btn-danger",
};

const sizeClass = computed(() =>
  props.size === "sm"
    ? "h-[var(--bdg-ctl-md)] px-2 text-xs"
    : "h-[var(--bdg-ctl-lg)] px-4 text-[length:var(--bdg-fs-13)]",
);

const variantClasses = computed(() => {
  if (!isGlass) {
    return [
      sizeClass.value,
      "text-fg",
      props.variant === "solid" &&
        "bg-accent text-surface hover:brightness-110",
      props.variant === "soft" && "bg-accent/15 text-accent hover:bg-accent/25",
      props.variant === "danger" &&
        "bg-danger/15 text-danger hover:bg-danger/25",
      props.variant === "ghost" && "hover:bg-fg/10",
    ];
  }
  return [
    props.bare ? "lg-toolbar-item" : sizeClass.value,
    !props.bare && props.liquid ? LIQUID_CLASS[props.variant] : "",
    /* 玻璃底上的文字色：solid / danger 的 tint 底偏亮，用白字；其余仍是 text-fg。 */
    !props.bare &&
    props.liquid &&
    (props.variant === "solid" || props.variant === "danger")
      ? "text-white"
      : "text-fg",
    props.bare && props.variant === "solid" && "text-accent",
    !props.bare &&
      !props.liquid &&
      props.variant === "solid" &&
      "bg-accent text-surface hover:brightness-110",
    !props.bare &&
      !props.liquid &&
      props.variant === "soft" &&
      "bg-accent/15 text-accent hover:bg-accent/25",
    !props.bare &&
      !props.liquid &&
      props.variant === "danger" &&
      "bg-danger/15 text-danger hover:bg-danger/25",
    !props.bare &&
      !props.liquid &&
      props.variant === "ghost" &&
      "hover:bg-fg/10",
  ];
});
</script>

<template>
  <button
    type="button"
    :disabled="disabled || loading"
    class="inline-flex items-center justify-center gap-1 rounded-ui font-medium transition-colors disabled:cursor-default disabled:opacity-[var(--bdg-disabled-opacity)]"
    :class="variantClasses"
  >
    <LoaderCircle v-if="loading" class="size-3.5 animate-spin" />
    <slot />
  </button>
</template>
