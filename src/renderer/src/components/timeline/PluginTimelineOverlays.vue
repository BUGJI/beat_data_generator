<script setup lang="ts">
import { computed, onBeforeUnmount } from "vue";
import { timelineOverlays } from "../../plugins/registry";
import { createMountBinder } from "../../plugins/mountBinder";

/**
 * Hosts plugin timeline overlays. Mirrors TimelineNotes' layer model: a
 * full-bleed, pointer-events:none layer inside the timeline viewport; each
 * overlay gets its own container that fills it. Interactive children opt into
 * pointer-events:auto themselves.
 */

const binder = createMountBinder((key) => {
  const sep = key.indexOf(":");
  const pluginId = key.slice(0, sep);
  const uid = Number(key.slice(sep + 1));
  const o = timelineOverlays.find(
    (x) => x.pluginId === pluginId && x.uid === uid,
  );
  return o ? o.def.mount : null;
}, "timeline overlay");
// Cache the ref callback per overlay key; function refs fire on every update,
// and the binder keeps repeated calls from remounting (which clears plugin DOM).
const refs = new Map<string, (el: unknown) => void>();

function refFor(key: string): (el: unknown) => void {
  let cb = refs.get(key);
  if (!cb) {
    cb = (el) => binder.bind(key, el as HTMLElement | null);
    refs.set(key, cb);
  }
  return cb;
}

const list = computed(() =>
  timelineOverlays.map((o) => ({
    key: `${o.pluginId}:${o.uid}`,
    z: o.def.z ?? 0,
  })),
);

onBeforeUnmount(() => {
  binder.dispose();
});
</script>

<template>
  <div class="plugin-timeline-layer">
    <div
      v-for="o in list"
      :key="o.key"
      class="plugin-timeline-overlay"
      :style="{ zIndex: String(o.z) }"
      :ref="refFor(o.key)"
    />
  </div>
</template>

<style scoped>
.plugin-timeline-layer {
  position: absolute;
  inset: 0;
  z-index: 1;
  pointer-events: none;
  overflow: hidden;
}
.plugin-timeline-overlay {
  position: absolute;
  inset: 0;
  pointer-events: none;
}
</style>
