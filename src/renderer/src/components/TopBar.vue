<script setup lang="ts">
import { computed, onMounted, ref } from "vue";
import { useI18n } from "vue-i18n";
import {
  Activity,
  ChevronDown,
  ChevronRight,
  Circle,
  CircleDot,
  Copy,
  Download,
  FileDown,
  FilePlus,
  FileText,
  Files,
  FolderOpen,
  History,
  LayoutGrid,
  LibraryBig,
  MoveHorizontal,
  Pencil,
  Redo2,
  RotateCcwClock,
  Scissors,
  Settings,
  SquareDashedMousePointer,
  Undo2,
  ZoomIn,
  ZoomOut,
} from "@lucide/vue";
import {
  actions as pluginActions,
  panels as pluginPanels,
  importers as pluginImporters,
  exporters as pluginExporters,
  localeText,
  openPanel,
  closePanel,
  isPanelOpen,
} from "../plugins/registry";
import { pluginEntries, pluginName } from "../plugins/host";
import {
  newProject,
  openProject,
  reopenRecoveryOffer,
  recoveryAvailable,
  saveProject,
  saveProjectQuick,
} from "../services/projectIO";
import { openAudioDialog } from "../services/audioIO";
import { copyMarkerGroup, pasteMarkerGroup } from "../services/clipboard";
import { canRedo, canUndo, redo, undo } from "../services/history";
import { useProjectStore, removeSelectedMarkers } from "../stores/project";
import { selectAllMarkers } from "../stores/selection";
import { toast } from "../ui/toast";
import { t as translate } from "../utils/text";
import { setSettingsOpen } from "../stores/settings";
import { useViewStore, zoomBy, fitZoom } from "../stores/view";
import { MAX_PX_PER_SEC, MIN_PX_PER_SEC } from "../metrics";
import { useSettingsStore } from "../stores/settings";
import { useUiStore } from "../stores/ui";
import UiButton from "./ui/UiButton.vue";
import UiDropdownItem from "./ui/UiDropdownItem.vue";
import UiDropdownLabel from "./ui/UiDropdownLabel.vue";
import UiDropdownSeparator from "./ui/UiDropdownSeparator.vue";
import UiMenu from "./ui/UiMenu.vue";
import UiTooltip from "./ui/UiTooltip.vue";
import { isGlassTheme } from "../theme-mode";
import appIconUrl from "../assets/app-icon.png";
import { useWindowChrome } from "../composables/useWindowChrome";
import TitleBarControls from "./TitleBarControls.vue";

const { t } = useI18n();
const isGlass = isGlassTheme();
const project = useProjectStore();
const view = useViewStore();
const settings = useSettingsStore();
const ui = useUiStore();
const { chrome, control, hasCustomTitleBar, isMac, isRestore } =
  useWindowChrome();
const appName = computed(
  () => settings.settings.appName.trim() || t("app.name"),
);

interface PluginMenuChild {
  kind: "action" | "panel";
  uid: number;
  label: string;
  open: boolean;
}

interface PluginMenuGroup {
  pluginId: string;
  name: string;
  children: PluginMenuChild[];
}

const pluginMenu = computed<PluginMenuGroup[]>(() => {
  const groups = new Map<string, PluginMenuGroup>();
  const nameOf = (pluginId: string): string => {
    const e = pluginEntries.find((x) => x.id === pluginId);
    return e ? pluginName(e) : pluginId;
  };
  const ensure = (pluginId: string): PluginMenuGroup => {
    let g = groups.get(pluginId);
    if (!g) {
      g = { pluginId, name: nameOf(pluginId), children: [] };
      groups.set(pluginId, g);
    }
    return g;
  };
  for (const a of pluginActions) {
    ensure(a.pluginId).children.push({
      kind: "action",
      uid: a.uid,
      label: localeText(a.def.label),
      open: false,
    });
  }
  for (const p of pluginPanels) {
    ensure(p.pluginId).children.push({
      kind: "panel",
      uid: p.uid,
      label: localeText(p.def.title),
      open: isPanelOpen(p.pluginId, p.uid),
    });
  }
  return [...groups.values()];
});

function runPluginDef(
  run: () => void | Promise<void>,
  labelForErr?: string,
): void {
  try {
    const r = run();
    if (r && typeof (r as Promise<void>).then === "function") void r;
  } catch (err) {
    console.error(`[plugins] ${labelForErr ?? "contribution"} failed`, err);
  }
}

function onPluginItem(item: PluginMenuChild): void {
  if (item.kind === "action") {
    const a = pluginActions.find((x) => x.uid === item.uid);
    if (a) runPluginDef(a.def.run);
    return;
  }
  const p = pluginPanels.find((x) => x.uid === item.uid);
  if (!p) return;
  if (isPanelOpen(p.pluginId, p.uid)) closePanel(p.pluginId, p.uid);
  else openPanel(p.pluginId, p.uid);
}

function onPluginCmd(cmd: string): void {
  if (!cmd) return;
  const kind = cmd[0] === "a" ? "action" : "panel";
  const uid = Number(cmd.slice(1));
  if (!Number.isFinite(uid)) return;
  const item: PluginMenuChild | null =
    kind === "action"
      ? (pluginActions
          .filter((a) => a.uid === uid)
          .map((a) => ({
            kind: "action" as const,
            uid: a.uid,
            label: localeText(a.def.label),
            open: false,
          }))[0] ?? null)
      : (pluginPanels
          .filter((p) => p.uid === uid)
          .map((p) => ({
            kind: "panel" as const,
            uid: p.uid,
            label: localeText(p.def.title),
            open: isPanelOpen(p.pluginId, p.uid),
          }))[0] ?? null);
  if (item) onPluginItem(item);
}

const recents = ref<Array<{ path: string; title: string }>>([]);

async function loadRecents(): Promise<void> {
  recents.value = await window.api.getRecents();
}

function onCmd(cmd: string): void {
  if (cmd.startsWith("recent-")) {
    const idx = Number(cmd.slice("recent-".length));
    const item = recents.value[idx];
    if (item) void openProject(item.path);
    return;
  }
  if (cmd.startsWith("exp-")) {
    const uid = Number(cmd.slice("exp-".length));
    const e = pluginExporters.find((x) => x.uid === uid);
    if (e) runPluginDef(e.def.run);
    return;
  }
  if (cmd.startsWith("imp-")) {
    const uid = Number(cmd.slice("imp-".length));
    const im = pluginImporters.find((x) => x.uid === uid);
    if (im) runPluginDef(im.def.run);
    return;
  }
  switch (cmd) {
    case "new":
      void newProject();
      break;
    case "open-project":
      void openProject();
      break;
    case "recover-unsaved":
      reopenRecoveryOffer();
      break;
    case "open-audio":
      void openAudioDialog();
      break;
    case "save":
      void saveProjectQuick();
      break;
    case "save-as":
      void saveProject(true);
      break;
    case "undo":
      undo();
      break;
    case "redo":
      redo();
      break;
    case "copy":
      copyMarkerGroup();
      break;
    case "cut": {
      if (!copyMarkerGroup()) break;
      const before = project.markers.length;
      if (removeSelectedMarkers()) {
        toast.undo(
          translate("dialogs.deletedMarkers", {
            n: before - project.markers.length,
          }),
          undo,
        );
      }
      break;
    }
    case "paste":
      pasteMarkerGroup();
      break;
    case "select-all":
      selectAllMarkers();
      break;
    case "export":
      ui.openExport("timestamps");
      break;
    case "export-edl":
      ui.openExport("edl");
      break;
  }
}

function onFit(): void {
  fitZoom(window.innerWidth * 0.62);
}

/**
 * Draggable regions swallow pointer events, so Electron handles double-click
 * on the empty bar natively. This catches double-clicks that land on the
 * non-drag gaps inside the menu / action clusters and keeps the behaviour
 * consistent across the whole bar (macOS keeps its system double-click pref).
 */
function onHeaderDblClick(e: MouseEvent): void {
  if (!hasCustomTitleBar || isMac || chrome.value.fullscreen) return;
  if (e.button !== 0) return;
  const target = e.target as Element | null;
  if (
    target?.closest(
      "button, a, input, textarea, select, [role='menu'], [role='menubar']",
    )
  )
    return;
  control("toggleMaximize");
}

const zoomInDisabled = computed(() => view.pxPerSec >= MAX_PX_PER_SEC);
const zoomOutDisabled = computed(() => view.pxPerSec <= MIN_PX_PER_SEC);

// History has no reactive store, so re-check it whenever the Edit menu opens.
const historyNonce = ref(0);
const undoDisabled = computed(() => {
  void historyNonce.value;
  return !canUndo();
});
const redoDisabled = computed(() => {
  void historyNonce.value;
  return !canRedo();
});
onMounted(() => {
  void loadRecents();
});
</script>

<template>
  <header
    class="topbar"
    :class="{
      'is-custom-frame': hasCustomTitleBar,
      'is-blurred': hasCustomTitleBar && !chrome.focused,
      'is-fullscreen': hasCustomTitleBar && chrome.fullscreen,
      'platform-darwin': hasCustomTitleBar && isMac,
    }"
    @dblclick="onHeaderDblClick"
  >
    <div
      v-if="hasCustomTitleBar && !chrome.fullscreen"
      class="titlebar-brand"
      :class="{ 'has-title': settings.settings.titleBarShowAppName }"
    >
      <img class="titlebar-icon" :src="appIconUrl" alt="" draggable="false" />
      <span
        v-if="settings.settings.titleBarShowAppName"
        class="titlebar-title"
        :title="appName"
        >{{ appName }}</span
      >
    </div>
    <div class="topbar-menus">
      <UiMenu @select="onCmd" @update:open="(v: boolean) => v && loadRecents()">
        <template #trigger>
          <button
            class="menu-btn"
            :class="{ 'liquid-glass': isGlass }"
            :data-liquid-clear="isGlass ? '' : undefined"
            :data-liquid-morph="isGlass ? '' : undefined"
            :aria-label="t('menu.file')"
            :title="t('menu.file')"
          >
            <FilePlus class="size-3.5" /><span class="menu-label">{{
              t("menu.file")
            }}</span>
            <ChevronDown class="caret" />
          </button>
        </template>
        <UiDropdownItem value="new">
          <FilePlus class="size-3.5" />{{ t("menu.new") }}
        </UiDropdownItem>
        <UiDropdownItem value="open-project">
          <FolderOpen class="size-3.5" />{{ t("menu.openProject") }}
          <span class="kbd">Ctrl+O</span>
        </UiDropdownItem>
        <UiDropdownItem v-if="recoveryAvailable" value="recover-unsaved">
          <RotateCcwClock v-if="isGlass" class="size-3.5" /><History
            v-else
            class="size-3.5"
          />{{ t("menu.recoverUnsaved") }}
        </UiDropdownItem>
        <UiDropdownItem value="open-audio">
          <FileDown class="size-3.5" />{{ t("menu.openAudio") }}
          <span class="kbd">Ctrl+Shift+O</span>
        </UiDropdownItem>
        <UiDropdownItem
          v-for="(r, i) in recents"
          :key="r.path"
          :value="`recent-${i}`"
        >
          <Files class="size-3.5" />
          <span class="recent-title" :title="r.path">{{ r.title }}</span>
        </UiDropdownItem>
        <UiDropdownItem v-if="!recents.length" value="no-recent" disabled>
          <span class="recent-empty">{{ t("menu.noRecent") }}</span>
        </UiDropdownItem>
        <UiDropdownSeparator />
        <UiDropdownItem value="save">
          <FileText class="size-3.5" />{{ t("menu.saveProject") }}
          <span class="kbd">Ctrl+S</span>
        </UiDropdownItem>
        <UiDropdownItem value="save-as">
          <Copy class="size-3.5" />{{ t("menu.saveProjectAs") }}
          <span class="kbd">Ctrl+Shift+S</span>
        </UiDropdownItem>
        <template v-if="pluginImporters.length">
          <UiDropdownSeparator />
          <UiDropdownLabel>{{ t("menu.import") }}</UiDropdownLabel>
          <UiDropdownItem
            v-for="im in pluginImporters"
            :key="`imp-${im.uid}`"
            :value="`imp-${im.uid}`"
          >
            <FileDown class="size-3.5" />
            <span class="plug-label">{{ localeText(im.def.label) }}</span>
          </UiDropdownItem>
        </template>
      </UiMenu>

      <UiMenu
        @select="onCmd"
        @update:open="(v: boolean) => v && historyNonce++"
      >
        <template #trigger>
          <button
            class="menu-btn"
            :class="{ 'liquid-glass': isGlass }"
            :data-liquid-clear="isGlass ? '' : undefined"
            :data-liquid-morph="isGlass ? '' : undefined"
            :aria-label="t('menu.edit')"
            :title="t('menu.edit')"
          >
            <Pencil class="size-3.5" /><span class="menu-label">{{
              t("menu.edit")
            }}</span>
            <ChevronDown class="caret" />
          </button>
        </template>
        <UiDropdownItem value="undo" :disabled="undoDisabled">
          <Undo2 class="size-3.5" />{{ t("menu.undo") }}
          <span class="kbd">Ctrl+Z</span>
        </UiDropdownItem>
        <UiDropdownItem value="redo" :disabled="redoDisabled">
          <Redo2 class="size-3.5" />{{ t("menu.redo") }}
          <span class="kbd">Ctrl+Shift+Z</span>
        </UiDropdownItem>
        <UiDropdownSeparator />
        <UiDropdownItem value="cut">
          <Scissors class="size-3.5" />{{ t("menu.cut") }}
          <span class="kbd">Ctrl+X</span>
        </UiDropdownItem>
        <UiDropdownItem value="copy">
          <Copy class="size-3.5" />{{ t("menu.copy") }}
          <span class="kbd">Ctrl+C</span>
        </UiDropdownItem>
        <UiDropdownItem value="paste">
          <Files class="size-3.5" />{{ t("menu.paste") }}
          <span class="kbd">Ctrl+V</span>
        </UiDropdownItem>
      </UiMenu>

      <UiMenu @select="onCmd">
        <template #trigger>
          <button
            class="menu-btn"
            :class="{ 'liquid-glass': isGlass }"
            :data-liquid-clear="isGlass ? '' : undefined"
            :data-liquid-morph="isGlass ? '' : undefined"
            :aria-label="t('menu.select')"
            :title="t('menu.select')"
          >
            <SquareDashedMousePointer class="size-3.5" /><span
              class="menu-label"
              >{{ t("menu.select") }}</span
            >
            <ChevronDown class="caret" />
          </button>
        </template>
        <UiDropdownItem value="select-all">
          <SquareDashedMousePointer class="size-3.5" />{{ t("menu.selectAll") }}
        </UiDropdownItem>
      </UiMenu>

      <UiMenu v-if="pluginMenu.length" @select="onPluginCmd">
        <template #trigger>
          <button
            class="menu-btn"
            :class="{ 'liquid-glass': isGlass }"
            :data-liquid-clear="isGlass ? '' : undefined"
            :data-liquid-morph="isGlass ? '' : undefined"
            :aria-label="t('menu.plugins')"
            :title="t('menu.plugins')"
          >
            <LayoutGrid class="size-3.5" /><span class="menu-label">{{
              t("menu.plugins")
            }}</span>
            <ChevronDown class="caret" />
          </button>
        </template>
        <template v-for="g in pluginMenu" :key="g.pluginId">
          <UiDropdownLabel>{{ g.name }}</UiDropdownLabel>
          <UiDropdownItem
            v-for="ch in g.children"
            :key="`${g.pluginId}-${ch.uid}`"
            :value="(ch.kind === 'action' ? 'a' : 'p') + ch.uid"
            :class="{ 'plug-open': ch.kind === 'panel' && ch.open }"
          >
            <CircleDot
              v-if="ch.kind === 'panel' && ch.open"
              class="plug-check size-3.5"
            />
            <Circle
              v-else-if="ch.kind === 'panel'"
              class="plug-check size-3.5"
            />
            <ChevronRight v-else class="plug-check size-3.5" />
            <span class="plug-label">{{ ch.label }}</span>
          </UiDropdownItem>
        </template>
      </UiMenu>

      <UiMenu @select="onCmd">
        <template #trigger>
          <button
            class="menu-btn"
            :class="{ 'liquid-glass': isGlass }"
            :data-liquid-clear="isGlass ? '' : undefined"
            :data-liquid-morph="isGlass ? '' : undefined"
            :aria-label="t('menu.exportMenu')"
            :title="t('menu.exportMenu')"
          >
            <Download class="size-3.5" /><span class="menu-label">{{
              t("menu.exportMenu")
            }}</span>
            <ChevronDown class="caret" />
          </button>
        </template>
        <UiDropdownItem value="export">
          <Download class="size-3.5" />{{ t("menu.export") }}
        </UiDropdownItem>
        <UiDropdownItem value="export-edl">
          <LibraryBig class="size-3.5" />{{ t("menu.exportEdl") }}
        </UiDropdownItem>
        <template v-if="pluginExporters.length">
          <UiDropdownSeparator />
          <UiDropdownLabel>{{ t("menu.pluginExports") }}</UiDropdownLabel>
          <UiDropdownItem
            v-for="ex in pluginExporters"
            :key="`exp-${ex.uid}`"
            :value="`exp-${ex.uid}`"
          >
            <Download class="size-3.5" />
            <span class="plug-label">{{ localeText(ex.def.label) }}</span>
          </UiDropdownItem>
        </template>
      </UiMenu>
    </div>

    <div class="grow">
      <span
        v-if="project.dirty"
        class="top-dirty"
        :title="t('toolbar.unsavedDot')"
      >
        <span class="top-dirty-dot" aria-hidden="true" />
        <span class="top-dirty-label">{{ t("toolbar.unsavedDot") }}</span>
      </span>
    </div>

    <div class="topbar-actions">
      <template v-if="isGlass">
        <div class="zoom-group" role="group">
          <button
            type="button"
            class="zoom-glass liquid-glass"
            aria-hidden="true"
            tabindex="-1"
            data-liquid-delegate=".zoom-btn"
            data-liquid-move=".zoom-icons"
            data-liquid-clear
          />
          <div class="zoom-icons">
            <UiTooltip :content="t('menu.zoomOut')">
              <button
                type="button"
                class="zoom-btn"
                :disabled="zoomOutDisabled"
                @click="zoomBy(1 / 1.3)"
              >
                <ZoomOut />
              </button>
            </UiTooltip>
            <UiTooltip :content="t('menu.zoomIn')">
              <button
                type="button"
                class="zoom-btn"
                :disabled="zoomInDisabled"
                @click="zoomBy(1.3)"
              >
                <ZoomIn />
              </button>
            </UiTooltip>
            <UiTooltip :content="t('menu.zoomFit')">
              <button type="button" class="zoom-btn" @click="onFit">
                <MoveHorizontal />
              </button>
            </UiTooltip>
          </div>
        </div>

        <div v-if="settings.settings.audioPanel" class="tb-plain" role="group">
          <UiTooltip :content="t('settings.cats.audio')">
            <button
              type="button"
              class="ana-btn liquid-glass"
              :class="{ on: ui.analysisOpen, 'liquid-tinted': ui.analysisOpen }"
              :aria-pressed="ui.analysisOpen"
              data-liquid-hover
              data-liquid-clear
              @click="ui.analysisOpen = !ui.analysisOpen"
            >
              <Activity />
            </button>
          </UiTooltip>
        </div>

        <div class="tb-plain" role="group">
          <UiTooltip :content="t('settings.title')">
            <button
              type="button"
              class="help-btn liquid-glass"
              data-liquid-hover
              data-liquid-clear
              @click="setSettingsOpen(true)"
            >
              <Settings />
            </button>
          </UiTooltip>
        </div>
      </template>
      <template v-else>
        <div class="zoom-group">
          <UiTooltip :content="t('menu.zoomOut')">
            <UiButton
              size="sm"
              :disabled="zoomOutDisabled"
              @click="zoomBy(1 / 1.3)"
            >
              <ZoomOut class="size-4" />
            </UiButton>
          </UiTooltip>
          <UiTooltip :content="t('menu.zoomIn')">
            <UiButton size="sm" :disabled="zoomInDisabled" @click="zoomBy(1.3)">
              <ZoomIn class="size-4" />
            </UiButton>
          </UiTooltip>
          <UiTooltip :content="t('menu.zoomFit')">
            <UiButton size="sm" @click="onFit">
              <MoveHorizontal class="size-4" />
            </UiButton>
          </UiTooltip>
        </div>

        <UiTooltip
          v-if="settings.settings.audioPanel"
          :content="t('settings.cats.audio')"
        >
          <UiButton
            class="ana-btn"
            size="sm"
            :variant="ui.analysisOpen ? 'soft' : 'ghost'"
            @click="ui.analysisOpen = !ui.analysisOpen"
          >
            <Activity class="size-4" />
          </UiButton>
        </UiTooltip>

        <UiTooltip :content="t('settings.title')">
          <UiButton class="help-btn" size="sm" @click="setSettingsOpen(true)">
            <Settings class="size-4" />
          </UiButton>
        </UiTooltip>
      </template>
    </div>

    <TitleBarControls
      v-if="hasCustomTitleBar && !isMac && !chrome.fullscreen"
      :restore="isRestore"
      :dimmed="!chrome.focused"
      @control="control"
    />
  </header>
</template>

<style scoped>
/* Theme-scoped styles: live glass block, then the preserved classic block. */
:where(html[data-bdg-theme="glass"]) .topbar {
  height: var(--bdg-toolbar-h);
  display: flex;
  align-items: center;
  gap: var(--bdg-space-micro);
  padding: 0 var(--bdg-space);
  background: var(--bdg-bg-raised);
  border-bottom: 1px solid var(--bdg-border);
  flex: none;
}
:where(html[data-bdg-theme="glass"]) .top-dirty {
  flex: none;
  display: inline-flex;
  align-items: center;
  gap: var(--bdg-space-micro);
  height: 24px;
  padding: 0 var(--bdg-space-tight);
  border-radius: 999px;
  background: rgb(var(--bdg-amber-rgb) / 0.12);
  color: var(--bdg-amber);
  font-size: var(--bdg-fs-11);
  white-space: nowrap;
  cursor: default;
}
:where(html[data-bdg-theme="glass"]) .top-dirty-dot {
  width: 6px;
  height: 6px;
  border-radius: 50%;
  background: currentColor;
}
:where(html[data-bdg-theme="glass"]) .menu-btn {
  position: relative;
  z-index: 26;
  display: inline-flex;
  align-items: center;
  gap: 7px;
  height: 34px;
  padding: 0 16px 0 12px;
  background: rgb(var(--bdg-neutral) / 0.12);
  color: var(--bdg-text);
  border: 0;
  border-radius: 999px;
  box-shadow:
    inset 0 0 0 0.5px rgb(255 255 255 / 0.12),
    inset 0 1px 1px rgb(255 255 255 / 0.06);
  -webkit-backdrop-filter: blur(12px) saturate(1.4);
  backdrop-filter: blur(12px) saturate(1.4);
  font-size: var(--bdg-fs-12-5);
  font-weight: 600;
  cursor: pointer;
  font-family: inherit;
  white-space: nowrap;
  will-change: transform;
  transition: background 140ms ease;
}
/* Installed glass trigger: the WebGL LiquidButton paints the idle glass,
   press light and deformation. Hide the CSS fallback material/noise while the
   engine owns the button. */
:where(html[data-bdg-theme="glass"])
  .menu-btn.liquid-native-hidden:not(.liquid-morph-owned),
:where(html[data-bdg-theme="glass"])
  .menu-btn.liquid-native-hidden:not(.liquid-morph-owned):hover,
:where(html[data-bdg-theme="glass"])
  .menu-btn.liquid-native-hidden:not(.liquid-morph-owned):active {
  background: transparent !important;
  box-shadow: none !important;
  -webkit-backdrop-filter: none !important;
  backdrop-filter: none !important;
  pointer-events: none !important;
}
/* GlisseMenu's own morph / close-rebound animation keeps its original CSS
   material on the native button while it owns the trigger. */
:where(html[data-bdg-theme="glass"])
  .menu-btn.liquid-native-hidden.liquid-morph-owned {
  background: rgb(var(--bdg-neutral) / 0.12) !important;
  box-shadow:
    inset 0 0 0 0.5px rgb(255 255 255 / 0.12),
    inset 0 1px 1px rgb(255 255 255 / 0.06) !important;
  -webkit-backdrop-filter: blur(12px) saturate(1.4) !important;
  backdrop-filter: blur(12px) saturate(1.4) !important;
  pointer-events: none !important;
}
:where(html[data-bdg-theme="glass"]) .menu-btn > svg {
  width: 15px;
  height: 15px;
  color: var(--bdg-accent);
}
:where(html[data-bdg-theme="glass"]) .menu-btn > svg.caret {
  width: 12px;
  height: 12px;
  margin-left: -3px;
  color: currentColor;
  opacity: 0.55;
}
:where(html[data-bdg-theme="glass"]) .menu-btn:hover {
  background: rgb(var(--bdg-neutral) / 0.2);
}
:where(html[data-bdg-theme="glass"]) .menu-btn:active {
  transform: scale(0.94);
  background: rgb(var(--bdg-neutral) / 0.26);
}
:where(html[data-bdg-theme="glass"]) .menu-btn:focus-visible,
:where(html[data-bdg-theme="glass"]) .zoom-btn:focus-visible,
:where(html[data-bdg-theme="glass"]) .ana-btn:focus-visible,
:where(html[data-bdg-theme="glass"]) .help-btn:focus-visible {
  outline: 2px solid var(--bdg-accent);
  outline-offset: 2px;
}
:where(html[data-bdg-theme="glass"]) .menu-btn[data-state="open"] {
  background: rgb(var(--bdg-accent-rgb) / 0.18);
  box-shadow: inset 0 0 0 0.5px rgb(var(--bdg-accent-rgb) / 0.5);
}
:where(html[data-bdg-theme="glass"]) .grow {
  flex: 1;
}
:where(html[data-bdg-theme="glass"]) .zoom-group {
  gap: 2px;
}
:where(html[data-bdg-theme="glass"]) .help-btn,
:where(html[data-bdg-theme="glass"]) .ana-btn {
  margin-left: 0;
}
:where(html[data-bdg-theme="glass"]) .ana-btn.on {
  color: var(--bdg-accent);
}
:where(html[data-bdg-theme="glass"]) .plug-check {
  display: inline-flex;
  flex: none;
  width: 14px;
  height: 14px;
  color: var(--bdg-accent);
}
:where(html[data-bdg-theme="glass"]) .plug-label {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  max-width: 220px;
}
:where(html[data-bdg-theme="glass"]) .plug-open {
  color: var(--bdg-accent);
}
:where(html[data-bdg-theme="glass"]) .recent-title {
  max-width: 180px;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
:where(html[data-bdg-theme="glass"]) .recent-empty {
  color: var(--bdg-text-faint);
}
:where(html[data-bdg-theme="glass"]) .kbd {
  margin-left: auto;
  padding-left: var(--bdg-space);
  font-size: var(--bdg-fs-10-5);
  color: var(--bdg-text-dim);
  font-family: var(--bdg-font-mono);
}
:where(html[data-bdg-theme="classic"]) .topbar {
  height: var(--bdg-toolbar-h);
  display: flex;
  align-items: center;
  gap: var(--bdg-space-micro);
  padding: 0 var(--bdg-space);
  background: var(--bdg-bg-raised);
  border-bottom: 1px solid var(--bdg-border);
  flex: none;
}
/* Visible text, not just a colour dot, so the state does not rely on hue. */
:where(html[data-bdg-theme="classic"]) .top-dirty {
  flex: none;
  display: inline-flex;
  align-items: center;
  gap: var(--bdg-space-micro);
  height: 24px;
  padding: 0 var(--bdg-space-tight);
  border-radius: 999px;
  background: rgb(var(--bdg-amber-rgb) / 0.12);
  color: var(--bdg-amber);
  font-size: var(--bdg-fs-11);
  white-space: nowrap;
  cursor: default;
}
:where(html[data-bdg-theme="classic"]) .top-dirty-dot {
  width: 6px;
  height: 6px;
  border-radius: 50%;
  background: currentColor;
}
:where(html[data-bdg-theme="classic"]) .menu-btn {
  display: inline-flex;
  align-items: center;
  gap: var(--bdg-space-micro);
  background: transparent;
  color: var(--bdg-text);
  border: none;
  border-radius: var(--bdg-radius, 8px);
  padding: var(--bdg-space-tight);
  font-size: var(--bdg-fs-12-5);
  cursor: pointer;
  font-family: inherit;
  white-space: nowrap;
}
:where(html[data-bdg-theme="classic"]) .menu-btn:hover {
  background: rgb(var(--bdg-neutral) / 0.1);
}
:where(html[data-bdg-theme="classic"]) .menu-btn:focus-visible {
  outline: 2px solid var(--bdg-accent);
  outline-offset: 2px;
}
:where(html[data-bdg-theme="classic"]) .caret {
  width: 10px;
  height: 10px;
  opacity: 0.7;
}
:where(html[data-bdg-theme="classic"]) .grow {
  flex: 1;
}
:where(html[data-bdg-theme="classic"]) .zoom-group {
  display: flex;
  align-items: center;
  background: rgb(var(--bdg-neutral) / 0.06);
  border-radius: var(--bdg-radius, 8px);
  padding: 0 var(--bdg-space-micro);
}
:where(html[data-bdg-theme="classic"]) .help-btn {
  margin-left: var(--bdg-space-micro);
}
:where(html[data-bdg-theme="classic"]) .plug-check {
  display: inline-flex;
  flex: none;
  width: 14px;
  height: 14px;
  color: var(--bdg-accent);
}
:where(html[data-bdg-theme="classic"]) .plug-label {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  max-width: 220px;
}
:where(html[data-bdg-theme="classic"]) .plug-open {
  color: var(--bdg-accent);
}
:where(html[data-bdg-theme="classic"]) .recent-title {
  max-width: 180px;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
:where(html[data-bdg-theme="classic"]) .recent-empty {
  color: var(--bdg-text-faint);
}
:where(html[data-bdg-theme="classic"]) .kbd {
  margin-left: auto;
  padding-left: var(--bdg-space);
  font-size: var(--bdg-fs-10-5);
  color: var(--bdg-text-dim);
  font-family: var(--bdg-font-mono);
}

/* ── Merged title bar (only while the OS frame is hidden) ─────────────── */
.topbar.is-custom-frame {
  -webkit-app-region: drag;
  user-select: none;
  -webkit-user-select: none;
}

.topbar.is-custom-frame.is-fullscreen {
  /* Native fullscreen has nothing to drag; keep toolbar controls clickable. */
  -webkit-app-region: no-drag;
}

.topbar-menus,
.topbar-actions {
  display: flex;
  align-items: center;
  gap: var(--bdg-space-micro);
  flex: none;
}

/* The flexible middle doubles as the window drag area; the unsaved pill sits
   centered there instead of crowding the Export menu. */
.topbar .grow {
  display: flex;
  align-items: center;
  justify-content: center;
  min-width: 0;
}

.topbar.is-custom-frame .topbar-menus,
.topbar.is-custom-frame .topbar-actions {
  -webkit-app-region: no-drag;
}

/* Flush caption buttons reach the top-right corner like the native frame.
   Leave padding intact when no caption buttons are shown (macOS / fullscreen). */
.topbar.is-custom-frame:not(.platform-darwin):not(.is-fullscreen) {
  padding-right: 0;
}

.topbar.is-custom-frame .menu-label {
  white-space: nowrap;
}

/* Leave room for the native macOS traffic lights (hiddenInset). */
.topbar.is-custom-frame.platform-darwin:not(.is-fullscreen) {
  padding-left: 72px;
}

.titlebar-brand {
  position: relative;
  display: flex;
  align-items: center;
  gap: var(--bdg-space-tight);
  flex: none;
  min-width: 0;
  height: 100%;
  padding: 0 4px;
  color: var(--bdg-text-dim);
  font-size: var(--bdg-fs-12);
  font-weight: 500;
  letter-spacing: 0.01em;
  transition: color 140ms ease;
}

.titlebar-brand.has-title {
  padding: 0 12px 0 4px;
}

.titlebar-brand.has-title::after {
  content: "";
  position: absolute;
  right: 0;
  top: 50%;
  width: 1px;
  height: 18px;
  transform: translateY(-50%);
  background: var(--bdg-border-strong);
}

.titlebar-icon {
  width: 18px;
  height: 18px;
  flex: none;
  border-radius: 5px;
  object-fit: contain;
  -webkit-user-drag: none;
  transition:
    opacity 140ms ease,
    filter 140ms ease;
}

.titlebar-title {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  max-width: 160px;
}

/* Inactive window: dim like a native title bar. */
.topbar.is-blurred .titlebar-brand {
  color: var(--bdg-text-faint);
}

.topbar.is-blurred .titlebar-icon {
  opacity: 0.6;
  filter: saturate(0.6);
}

/* Narrow windows: compact brand + unsaved indicator. The menu row keeps its
   text labels at high zoom/compact widths (icons are dropped instead) so the
   menus never turn into ambiguous unlabeled glyphs. */
@media (max-width: 1180px) {
  .topbar.is-custom-frame .titlebar-title,
  .topbar.is-custom-frame .titlebar-brand.has-title::after {
    display: none;
  }

  .topbar.is-custom-frame .titlebar-brand,
  .topbar.is-custom-frame .titlebar-brand.has-title {
    padding: 0 4px;
  }
}

@media (max-width: 900px) {
  .topbar.is-custom-frame {
    padding-left: 10px;
  }

  .topbar.is-custom-frame .menu-btn {
    gap: 0;
    padding: 0 10px;
  }

  .topbar.is-custom-frame .menu-btn > svg {
    display: none;
  }
}
</style>
