import { onBeforeUnmount, onMounted, ref, watch, type Ref } from "vue";

/**
 * Track whether the settings navigation is laid out as a vertical sidebar
 * (wide panel) or a horizontal strip (narrow container query). The theme row
 * moves between the nav bottom and the content bottom accordingly.
 */
export function useVerticalSettingsNav(navScrollEl: Ref<HTMLElement | null>) {
  const verticalNav = ref(true);
  let observer: ResizeObserver | null = null;

  function measure(): void {
    const el = navScrollEl.value;
    if (!el) return;
    const dir = getComputedStyle(el).flexDirection;
    verticalNav.value = dir === "column" || dir === "column-reverse";
  }

  onMounted(() => {
    measure();
    observer = new ResizeObserver(measure);
    if (navScrollEl.value) observer.observe(navScrollEl.value);
    window.addEventListener("resize", measure);
  });

  watch(navScrollEl, (el, prev) => {
    if (prev) observer?.unobserve(prev);
    if (el) {
      observer?.observe(el);
      measure();
    }
  });

  onBeforeUnmount(() => {
    observer?.disconnect();
    observer = null;
    window.removeEventListener("resize", measure);
  });

  return verticalNav;
}
