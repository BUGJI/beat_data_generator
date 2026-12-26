import { computed, ref } from "vue";
import { defineStore } from "pinia";
import {
  ArrowDown,
  ArrowUp,
  AudioLines,
  AudioWaveform,
  CircleDot,
  CirclePause,
  CirclePlay,
  Feather,
  Footprints,
  Gauge,
  Grid3x3,
  Hash,
  Layers,
  List,
  Merge,
  MessageCircleQuestionMark,
  Minus,
  Monitor,
  Pin,
  Rabbit,
  ScrollText,
  Snail,
  Sparkles,
  TextAlignJustify,
  WandSparkles,
  WavesHorizontal,
  X,
} from "@lucide/vue";
import { useSettingsStore } from "../../stores/settings";
import { useProjectStore } from "../../stores/project";
import { beatsPerBarAt } from "../../meter";
import { applyAppName } from "../../services/settingsEffects";
import { patchSettings } from "../../services/settingsPersistence";
import { i18n, isLocale, LOCALES, setLocale } from "../../i18n";
import { THEME_PRESETS, THEME_TOKEN_ORDER } from "../../theme";
import type { SettingsData } from "@shared/settings";
import type { BeatFxId } from "@shared/beatFx";
import type { CatKey, ColOption, GroupDef, RowDef, SearchEntry } from "./types";
import { EXTRA_SEARCH, SEARCH_KEYWORDS } from "./searchKeywords";
import { buildFieldGroups } from "./rowDefinitions";

export type { SearchEntry } from "./types";

/**
 * The declarative settings model: every category's rows are described once here,
 * and the search index is derived from the same list, so a row can never be
 * rendered without also being searchable (and vice versa).
 *
 * It is a Pinia store so the modal shell and the extracted category section
 * share one instance of the sub-tab state and the row definitions.
 */

const t = i18n.global.t.bind(i18n.global);

export const useSettingsRowsStore = defineStore("settingsRows", () => {
  const settings = useSettingsStore();

  /**
   * Two-way binding for one settings field. Every plain field used to have its
   * own identical `computed({ get, set: patchSettings })` block; this helper is
   * type-safe on the key and keeps the store's setup short.
   */
  function settingModel<K extends keyof SettingsData>(key: K) {
    return computed<SettingsData[K]>({
      get: () => settings.settings[key],
      set: (value) => {
        void patchSettings({ [key]: value } as Partial<SettingsData>);
      },
    });
  }

  const simpleMode = settingModel("simpleMode");
  const devEnabled = settingModel("devEnabled");
  const devFreeInput = settingModel("devFreeInput");
  const logToFile = settingModel("logToFile");
  const stretchEngine = settingModel("stretchEngine");
  const stretchCacheMb = settingModel("stretchCacheMb");
  const closeMode = settingModel("closeMode");
  const animEnabled = settingModel("animEnabled");
  const rulerLabelCrossfade = settingModel("rulerLabelCrossfade");
  const rulerLabelFractionFade = settingModel("rulerLabelFractionFade");
  const rulerEdgeFade = settingModel("rulerEdgeFade");
  const rulerTickTransition = settingModel("rulerTickTransition");
  const followSmooth = settingModel("followSmooth");
  const gridAutoHide = settingModel("gridAutoHide");
  const bpmSegmentColors = settingModel("bpmSegmentColors");
  const bpmSegmentIntensity = settingModel("bpmSegmentIntensity");
  const quickBarLabels = settingModel("quickBarLabels");
  const projectBarChips = settingModel("projectBarChips");
  const uiMotion = settingModel("uiMotion");
  const themeCrossfade = settingModel("themeCrossfade");
  const menuMotion = settingModel("menuMotion");
  const beatFxMaster = settingModel("beatFxMaster");
  const beatPulse = settingModel("beatPulse");
  const beatFxDensity = settingModel("beatFxDensity");
  const motionSpeed = settingModel("motionSpeed");
  const reduceMotion = settingModel("reduceMotion");
  const followScroll = settingModel("followScroll");
  const followMode = settingModel("followMode");
  const followStepBeats = settingModel("followStepBeats");
  const followPercent = settingModel("followPercent");
  const rememberWindow = settingModel("rememberWindow");
  const customTitleBar = settingModel("customTitleBar");
  const titleBarShowAppName = settingModel("titleBarShowAppName");
  const showWelcome = settingModel("showWelcome");
  const autoSave = settingModel("autoSave");
  const checkUpdates = settingModel("checkUpdates");
  const autoSaveMinutes = settingModel("autoSaveMinutes");
  const defaultGridDiv = settingModel("defaultGridDiv");
  const snapByDefault = settingModel("snapByDefault");
  const magnetByDefault = settingModel("magnetByDefault");
  const magnetThresholdPx = settingModel("magnetThresholdPx");
  const magnetMarkers = settingModel("magnetMarkers");
  const magnetPlayhead = settingModel("magnetPlayhead");
  const magnetLoopEdges = settingModel("magnetLoopEdges");
  const magnetNotes = settingModel("magnetNotes");
  const selectAfterPlace = settingModel("selectAfterPlace");
  const openCardAfterPlace = settingModel("openCardAfterPlace");
  const clickEmptyLaneSeeks = settingModel("clickEmptyLaneSeeks");
  const quickPlaceByDefault = settingModel("quickPlaceByDefault");
  const timeAlignByDefault = settingModel("timeAlignByDefault");
  const nudgeStep = settingModel("nudgeStep");
  const pitchFollowByDefault = settingModel("pitchFollowByDefault");
  const defaultRate = settingModel("defaultRate");
  const defaultZoom = settingModel("defaultZoom");
  const wheelZoomStep = settingModel("wheelZoomStep");
  const wheelSeek = settingModel("wheelSeek");
  const undoLimit = settingModel("undoLimit");
  const ctrlSpeedPlay = settingModel("ctrlSpeedPlay");
  const countInBars = settingModel("countInBars");
  const gridMetronome = settingModel("gridMetronome");
  const beatOverlap = settingModel("beatOverlap");
  const beatAccent = settingModel("beatAccent");
  const beatAccentGain = settingModel("beatAccentGain");
  const outputProtection = settingModel("outputProtection");
  const alignDecimals = settingModel("alignDecimals");
  const alignRounding = settingModel("alignRounding");
  const audioAutoBpm = settingModel("audioAutoBpm");
  const audioAutoBeats = settingModel("audioAutoBeats");
  const audioLoopDetect = settingModel("audioLoopDetect");
  const audioLiveBpm = settingModel("audioLiveBpm");
  const audioSpectrum = settingModel("audioSpectrum");
  const audioPanel = settingModel("audioPanel");
  const analysisWindowMinutes = settingModel("analysisWindowMinutes");

  /** Nested beat-effect flags live in one map; replace it to keep patches atomic. */
  function beatFxModel(id: BeatFxId) {
    return computed<boolean>({
      get: () => settings.settings.beatFx[id] === true,
      set: (value) => {
        void patchSettings({
          beatFx: { ...settings.settings.beatFx, [id]: value },
        });
      },
    });
  }
  const laneGlow = beatFxModel("laneGlow");
  const markerFlash = beatFxModel("markerFlash");

  const beatFxDensityOptions = computed<ColOption[]>(() => [
    {
      value: "full",
      label: t("settings.display.beatFxDensityFull"),
      icon: Sparkles,
    },
    {
      value: "light",
      label: t("settings.display.beatFxDensityLight"),
      icon: Feather,
    },
  ]);

  const motionSpeedOptions = computed<ColOption[]>(() => [
    { value: "slow", label: t("settings.display.motionSlow"), icon: Snail },
    { value: "normal", label: t("settings.display.motionNormal"), icon: Gauge },
    { value: "fast", label: t("settings.display.motionFast"), icon: Rabbit },
  ]);

  const projectBarChipsOptions = computed<ColOption[]>(() => [
    {
      value: "auto",
      label: t("settings.display.projectBarChipsAuto"),
      icon: WandSparkles,
    },
    {
      value: "all",
      label: t("settings.display.projectBarChipsAll"),
      icon: List,
    },
    {
      value: "core",
      label: t("settings.display.projectBarChipsCore"),
      icon: Pin,
    },
  ]);

  const reduceMotionOptions = computed<ColOption[]>(() => [
    {
      value: "system",
      label: t("settings.display.reduceMotionSystem"),
      icon: Monitor,
    },
    {
      value: "on",
      label: t("settings.display.reduceMotionOn"),
      icon: CirclePause,
    },
    {
      value: "off",
      label: t("settings.display.reduceMotionOff"),
      icon: CirclePlay,
    },
  ]);

  const beatOverlapOptions = computed<ColOption[]>(() => [
    {
      value: "merge",
      label: t("settings.audio.beatOverlapMerge"),
      icon: Merge,
    },
    {
      value: "limit",
      label: t("settings.audio.beatOverlapLimit"),
      icon: TextAlignJustify,
    },
    {
      value: "stack",
      label: t("settings.audio.beatOverlapStack"),
      icon: Layers,
    },
  ]);

  /** One-line explanation of what the selected mixing mode does. */
  const beatOverlapHint = (): string =>
    t(
      beatOverlap.value === "merge"
        ? "settings.audio.beatOverlapMergeHint"
        : beatOverlap.value === "stack"
          ? "settings.audio.beatOverlapStackHint"
          : "settings.audio.beatOverlapLimitHint",
    );

  const nudgeStepOptions = computed<ColOption[]>(() => [
    { value: "grid", label: t("settings.edit.nudgeGrid"), icon: Grid3x3 },
    { value: "1", label: "1/1", icon: Hash },
    { value: "2", label: "1/2", icon: Hash },
    { value: "4", label: "1/4", icon: Hash },
    { value: "8", label: "1/8", icon: Hash },
    { value: "16", label: "1/16", icon: Hash },
    { value: "32", label: "1/32", icon: Hash },
  ]);

  const followModeOptions = computed<ColOption[]>(() => [
    {
      value: "smooth",
      label: t("settings.edit.followModeSmooth"),
      icon: WavesHorizontal,
    },
    {
      value: "step",
      label: t("settings.edit.followModeStep"),
      icon: Footprints,
    },
    {
      value: "page",
      label: t("settings.edit.followModePage"),
      icon: ScrollText,
    },
  ]);

  /** Shown under the smooth-follow switch while a discrete mode is active. */
  const followSmoothHint = (): string =>
    followMode.value === "smooth" ? "" : t("settings.display.followSmoothHint");

  /** Quick-pick step sizes; "1 bar" follows the project's meter. */
  const followStepPresetOptions = computed(() => {
    const bar = Math.min(
      16,
      Math.max(
        1,
        Math.round(beatsPerBarAt(useProjectStore().meterSegments, 0)),
      ),
    );
    return [
      ...[1, 2, 4, 8, 16].map((n) => ({
        value: n,
        label: t("settings.edit.followStepPresetBeat", { n }),
      })),
      { value: bar, label: t("settings.edit.followStepPresetBar") },
    ];
  });

  const stretchEngineOptions = computed<ColOption[]>(() => [
    {
      value: "soundtouch",
      label: t("settings.audio.engineSoundtouch"),
      icon: AudioLines,
    },
    {
      value: "signalsmith",
      label: t("settings.audio.engineSignalsmith"),
      icon: AudioWaveform,
    },
  ]);

  /** One-line tip for the currently selected time-stretch engine. */
  const stretchEngineHint = (): string =>
    t(
      stretchEngine.value === "signalsmith"
        ? "settings.audio.engineSignalsmithHint"
        : "settings.audio.engineSoundtouchHint",
    );

  const language = computed<string>({
    get: () => i18n.global.locale.value,
    set: (v: string) => {
      const loc = isLocale(v) ? v : "en";
      setLocale(loc);
      // persist so the main process dialogs and the welcome window follow too
      void patchSettings({ locale: loc });
      applyAppName();
    },
  });

  const languageOptions = computed(() =>
    LOCALES.map((l) => ({ value: l.value as string, label: l.label })),
  );
  const closeModeOptions = computed<ColOption[]>(() => [
    {
      value: "ask",
      label: t("settings.general.modeAsk"),
      icon: MessageCircleQuestionMark,
    },
    {
      value: "minimize",
      label: t("settings.general.modeMinimize"),
      icon: Minus,
    },
    { value: "close", label: t("settings.general.modeClose"), icon: X },
  ]);

  /** Behavior tip for the selected window-close mode. */
  const closeModeHint = (): string =>
    t(
      closeMode.value === "minimize"
        ? "settings.general.modeMinimizeHint"
        : closeMode.value === "close"
          ? "settings.general.modeCloseHint"
          : "settings.general.modeAskHint",
    );

  const alignRoundingOptions = computed<ColOption[]>(() => [
    {
      value: "round",
      label: t("settings.edit.roundRound"),
      icon: CircleDot,
    },
    {
      value: "floor",
      label: t("settings.edit.roundFloor"),
      icon: ArrowDown,
    },
    {
      value: "ceil",
      label: t("settings.edit.roundCeil"),
      icon: ArrowUp,
    },
  ]);

  // A concrete worked example so the rounding mode + precision are legible at a
  // glance, e.g. `1.3765 → 1.38`.
  const ROUND_SAMPLE = 1.3765;
  const alignRoundingHint = (): string => {
    const d = alignDecimals.value;
    const f = 10 ** d;
    const mode = alignRounding.value;
    const r =
      mode === "floor"
        ? Math.floor(ROUND_SAMPLE * f) / f
        : mode === "ceil"
          ? Math.ceil(ROUND_SAMPLE * f) / f
          : Math.round(ROUND_SAMPLE * f) / f;
    return t("settings.edit.roundExample", {
      from: ROUND_SAMPLE.toFixed(4),
      to: r.toFixed(d),
    });
  };

  /** Dev options gate: fields that only make sense when dev mode is on. */
  const devOnly = (): boolean => !devEnabled.value;
  const freeMin = (min: number) => (): number | undefined =>
    devFreeInput.value ? undefined : min;
  const freeMax = (max: number) => (): number | undefined =>
    devFreeInput.value ? undefined : max;

  const FIELD_GROUPS = buildFieldGroups({
    simpleMode,
    language,
    languageOptions,
    closeMode,
    closeModeOptions,
    closeModeHint,
    showWelcome,
    rememberWindow,
    customTitleBar,
    titleBarShowAppName,
    checkUpdates,
    followScroll,
    followMode,
    followModeOptions,
    followStepBeats,
    followStepPresetOptions,
    followSmoothHint,
    followPercent,
    ctrlSpeedPlay,
    countInBars,
    gridMetronome,
    beatOverlap,
    beatOverlapOptions,
    beatOverlapHint,
    beatAccent,
    beatAccentGain,
    outputProtection,
    alignDecimals,
    alignRounding,
    alignRoundingOptions,
    alignRoundingHint,
    autoSave,
    autoSaveMinutes,
    defaultGridDiv,
    snapByDefault,
    magnetByDefault,
    magnetThresholdPx,
    magnetMarkers,
    magnetPlayhead,
    magnetLoopEdges,
    magnetNotes,
    selectAfterPlace,
    openCardAfterPlace,
    clickEmptyLaneSeeks,
    quickPlaceByDefault,
    timeAlignByDefault,
    nudgeStep,
    nudgeStepOptions,
    pitchFollowByDefault,
    defaultRate,
    defaultZoom,
    wheelZoomStep,
    wheelSeek,
    undoLimit,
    audioAutoBpm,
    audioAutoBeats,
    audioLoopDetect,
    audioLiveBpm,
    audioSpectrum,
    audioPanel,
    analysisWindowMinutes,
    stretchEngine,
    stretchEngineOptions,
    stretchEngineHint,
    stretchCacheMb,
    gridAutoHide,
    bpmSegmentColors,
    bpmSegmentIntensity,
    quickBarLabels,
    projectBarChips,
    projectBarChipsOptions,
    animEnabled,
    rulerLabelCrossfade,
    rulerLabelFractionFade,
    rulerEdgeFade,
    rulerTickTransition,
    followSmooth,
    uiMotion,
    themeCrossfade,
    menuMotion,
    beatFxMaster,
    beatPulse,
    beatFxDensity,
    beatFxDensityOptions,
    laneGlow,
    markerFlash,
    motionSpeed,
    motionSpeedOptions,
    reduceMotion,
    reduceMotionOptions,
    devEnabled,
    devFreeInput,
    logToFile,
    devOnly,
    freeMin,
    freeMax,
  });

  /** Categories rendered from FIELD_GROUPS. */
  const fieldCats = Object.keys(FIELD_GROUPS) as CatKey[];

  function groupsOf(key: CatKey): GroupDef[] {
    const groups = FIELD_GROUPS[key] ?? [];
    return simpleMode.value ? groups.filter((g) => !g.expert) : groups;
  }

  // Theme page sub-tab, shared so the settings search can jump into it.
  const themeSub = ref<"preset" | "custom">("preset");

  // Selected sub-tab per category; falls back to the first group when unset.
  const subCat = ref<Partial<Record<CatKey, string>>>({});
  function activeGroup(key: CatKey): string {
    const groups = groupsOf(key);
    if (!groups.length) return "";
    const cur = subCat.value[key];
    if (cur && groups.some((g) => g.key === cur)) return cur;
    return groups[0]!.key;
  }
  function setSubCat(key: CatKey, group: string): void {
    subCat.value = { ...subCat.value, [key]: group };
  }
  function rowsInGroup(key: CatKey): RowDef[] {
    const g = groupsOf(key).find((x) => x.key === activeGroup(key));
    const rows = g?.rows ?? [];
    if (!simpleMode.value) return rows;
    const visible = rows.filter((r) => r.kind !== "field" || !r.expert);
    // Drop a section heading when every row under it was hidden (an expert-only
    // section would otherwise leave an empty title behind in simple mode).
    return visible.filter((row, index) => {
      if (row.kind !== "subhead") return true;
      const next = visible[index + 1];
      return next !== undefined && next.kind !== "subhead";
    });
  }

  // ---- search index ----
  const searchIndex: SearchEntry[] = [];
  for (const [catKey, groups] of Object.entries(FIELD_GROUPS) as Array<
    [CatKey, GroupDef[]]
  >) {
    for (const group of groups) {
      for (const row of group.rows) {
        const expert =
          group.expert === true ||
          (row.kind === "field" && row.expert === true) ||
          undefined;
        if (row.kind === "field")
          searchIndex.push({
            cat: catKey,
            group: group.key,
            key: row.key,
            keywords: SEARCH_KEYWORDS[`${catKey}.${row.key}`],
            expert,
            visible: row.showIf,
          });
        else if (row.kind === "custom" && row.searchKey)
          searchIndex.push({
            cat: catKey,
            group: group.key,
            key: row.searchKey,
            keywords: SEARCH_KEYWORDS[`${catKey}.${row.searchKey}`],
            expert,
          });
      }
    }
  }
  for (const token of THEME_TOKEN_ORDER) {
    searchIndex.push({
      cat: "theme",
      group: "custom",
      key: `tokens.${token}`,
      keywords: [token, "颜色", "color"],
    });
  }
  // Preset names are searchable too, so users can jump straight to a theme.
  for (const preset of THEME_PRESETS) {
    searchIndex.push({
      cat: "theme",
      group: "preset",
      key: `presets.${preset.name}`,
      keywords: ["主题", "预设", "theme", "preset", preset.name],
    });
  }
  searchIndex.push(...EXTRA_SEARCH);
  // Whole-page targets: these switch category without scrolling to a row.
  searchIndex.push(
    {
      cat: "shortcuts",
      key: "page",
      page: true,
      keywords: ["快捷键", "按键", "shortcut", "shortcuts", "keys", "keyboard"],
    },
    {
      cat: "plugins",
      key: "page",
      page: true,
      keywords: ["插件", "扩展", "plugin", "plugins", "market", "marketplace"],
    },
    {
      cat: "about",
      key: "page",
      page: true,
      keywords: [
        "关于",
        "版本",
        "更新",
        "应用名称",
        "标题",
        "about",
        "version",
        "update",
        "license",
        "app name",
        "title",
      ],
    },
  );

  return {
    // reactive field bindings
    simpleMode,
    uiMotion,
    themeCrossfade,
    menuMotion,
    devEnabled,
    closeMode,
    devFreeInput,
    logToFile,
    stretchEngine,
    stretchCacheMb,
    language,
    animEnabled,
    rulerLabelCrossfade,
    rulerLabelFractionFade,
    rulerEdgeFade,
    rulerTickTransition,
    followSmooth,
    gridAutoHide,
    bpmSegmentColors,
    bpmSegmentIntensity,
    beatFxMaster,
    beatPulse,
    laneGlow,
    markerFlash,
    motionSpeed,
    motionSpeedOptions,
    reduceMotion,
    reduceMotionOptions,
    followScroll,
    followMode,
    followModeOptions,
    followStepBeats,
    followPercent,
    rememberWindow,
    customTitleBar,
    titleBarShowAppName,
    showWelcome,
    autoSave,
    autoSaveMinutes,
    checkUpdates,
    ctrlSpeedPlay,
    countInBars,
    gridMetronome,
    beatOverlap,
    beatAccent,
    beatAccentGain,
    outputProtection,
    beatFxDensity,
    alignDecimals,
    alignRounding,
    audioAutoBpm,
    audioAutoBeats,
    audioLoopDetect,
    audioLiveBpm,
    audioSpectrum,
    audioPanel,
    analysisWindowMinutes,
    // row navigation
    fieldCats,
    groupsOf,
    activeGroup,
    setSubCat,
    rowsInGroup,
    themeSub,
    // search
    searchIndex,
  };
});
