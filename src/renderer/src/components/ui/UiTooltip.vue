<script setup lang="ts">
import {
  TooltipContent,
  TooltipPortal,
  TooltipRoot,
  TooltipTrigger,
} from "reka-ui";

withDefaults(
  defineProps<{
    content?: string;
    side?: "top" | "bottom" | "left" | "right";
    delay?: number;
  }>(),
  { side: "bottom", delay: 250 },
);
</script>

<template>
  <TooltipRoot :delay-duration="delay">
    <TooltipTrigger as-child><slot /></TooltipTrigger>
    <TooltipPortal>
      <TooltipContent
        :side="side"
        :side-offset="6"
        class="z-[var(--bdg-z-tooltip)] rounded-[var(--bdg-radius-lg)] border border-line bg-menu px-2 py-1 text-[length:var(--bdg-fs-11)] whitespace-nowrap text-fg shadow-xl"
      >
        {{ content }}
      </TooltipContent>
    </TooltipPortal>
  </TooltipRoot>
</template>
