import { z } from "zod";
import { BEAT_FX_IDS } from "./beatFx";
import { BEAT_OVERLAP_MODES } from "./beatClick";
import { FREE_NUMBERS, STRICT_NUMBERS, type NumberPolicy } from "./limits";
import { GH_PROXY_DEFAULT_HOST, normalizeProxyHost } from "./network";

/**
 * Persisted settings contract.
 *
 * The zod schema is the single source of truth for defaults, coercion and
 * clamping; `SettingsData` is inferred from it so main and renderer cannot
 * drift. Parsing strips unknown keys and repairs out-of-range/invalid values
 * instead of throwing, which is what the old hand-written `sanitize` did.
 *
 * Key name is kept identical to the previous interface so IPC payloads are
 * byte-compatible.
 */

/** Bump to force migration of persisted settings defaults. */
export const SETTINGS_VERSION = 3;

/**
 * What happened when the persisted settings file could not be read. The main
 * process stores it once per launch; the renderer shows a single toast.
 */
export interface SettingsRecoveryNotice {
  kind: "backup-restored" | "defaults-restored";
  /** Where the unreadable file was moved, when it could be preserved. */
  backupPath?: string;
}

/** Boolean that repairs to `def` for any non-boolean input. */
const bool = (def: boolean) => z.boolean().catch(def).default(def);

/** Integer clamped into [min, max] with a safe fallback (bypassed by free input). */
const intInRange = (
  policy: NumberPolicy,
  def: number,
  min: number,
  max: number,
) =>
  z.coerce
    .number()
    .catch(def)
    .default(def)
    .transform((v) =>
      policy.free ? v : Math.min(max, Math.max(min, Math.round(v))),
    );

/** Decimal clamped into [min, max] with a safe fallback (bypassed by free input). */
const numInRange = (
  policy: NumberPolicy,
  def: number,
  min: number,
  max: number,
) =>
  z.coerce
    .number()
    .catch(def)
    .default(def)
    .transform((v) => (policy.free ? v : Math.min(max, Math.max(min, v))));

export const CloseModeSchema = z.enum(["ask", "minimize", "close"]);

/** UI language preference; "auto" follows the OS/browser language. */
export const LocalePrefSchema = z
  .enum(["auto", "zh", "en", "ko"])
  .catch("auto")
  .default("auto");
export type LocalePref = z.infer<typeof LocalePrefSchema>;

/** How long the cached plugin-market index stays fresh. */
export const MarketCacheTtlSchema = z
  .enum(["1d", "3d", "7d", "30d"])
  .catch("3d")
  .default("3d");
export type MarketCacheTtl = z.infer<typeof MarketCacheTtlSchema>;

/** Duration in ms for each MarketCacheTtl value. */
export const MARKET_TTL_MS: Record<MarketCacheTtl, number> = {
  "1d": 24 * 60 * 60 * 1000,
  "3d": 3 * 24 * 60 * 60 * 1000,
  "7d": 7 * 24 * 60 * 60 * 1000,
  "30d": 30 * 24 * 60 * 60 * 1000,
};

/** Proxy source for marketplace / update network requests. */
export const ProxyModeSchema = z
  .enum(["system", "env", "off"])
  .catch("system")
  .default("system");
export type ProxyMode = z.infer<typeof ProxyModeSchema>;

export const AlignRoundingSchema = z.enum(["round", "floor", "ceil"]);
export type AlignRounding = z.infer<typeof AlignRoundingSchema>;

/**
 * Step used by the keyboard nudge shortcuts: "grid" follows the active grid
 * subdivision, otherwise the value is a beat subdivision denominator (1/N).
 */
export const NudgeStepSchema = z
  .enum(["grid", "1", "2", "4", "8", "16", "32"])
  .catch("grid")
  .default("grid");
export type NudgeStep = z.infer<typeof NudgeStepSchema>;

/** How the background image fills the window. */
export const BackgroundFitSchema = z
  .enum(["cover", "contain", "tile"])
  .catch("cover")
  .default("cover");
export type BackgroundFit = z.infer<typeof BackgroundFitSchema>;

/** Pitch-preserving time-stretch backend. */
export const StretchEngineSchema = z
  .enum(["soundtouch", "signalsmith"])
  .catch("signalsmith")
  .default("signalsmith");
export type StretchEngine = z.infer<typeof StretchEngineSchema>;

/** How coincident marker clicks are mixed into one output. */
export const BeatOverlapSchema = z
  .enum(BEAT_OVERLAP_MODES)
  .catch("limit")
  .default("limit");
export type BeatOverlap = z.infer<typeof BeatOverlapSchema>;

/** How many playback effect targets may animate per instant. */
export const BeatFxDensitySchema = z
  .enum(["full", "light"])
  .catch("full")
  .default("full");
export type BeatFxDensity = z.infer<typeof BeatFxDensitySchema>;

/**
 * Project-bar readout chips: "auto" folds the secondary readouts on narrow
 * windows, "all" always shows them, "core" keeps only markers and follow.
 */
export const ProjectBarChipsSchema = z
  .enum(["auto", "all", "core"])
  .catch("auto")
  .default("auto");
export type ProjectBarChips = z.infer<typeof ProjectBarChipsSchema>;

/** Global animation duration tier (slow = longer, fast = shorter). */
export const MotionSpeedSchema = z
  .enum(["slow", "normal", "fast"])
  .catch("normal")
  .default("normal");
export type MotionSpeed = z.infer<typeof MotionSpeedSchema>;

/**
 * How to honour the OS "reduce motion" preference: "system" follows it,
 * "on" always reduces, "off" ignores it (explicit opt-in to full motion).
 */
export const ReduceMotionSchema = z
  .enum(["system", "on", "off"])
  .catch("system")
  .default("system");
export type ReduceMotion = z.infer<typeof ReduceMotionSchema>;

/**
 * Playback follow behaviour:
 * - "smooth" eases the viewport toward the playhead,
 * - "step" jumps forward at fixed beat boundaries with no animation,
 * - "page" shifts one page when the playhead reaches the right safe zone.
 */
export const FollowModeSchema = z
  .enum(["smooth", "step", "page"])
  .catch("smooth")
  .default("smooth");
export type FollowMode = z.infer<typeof FollowModeSchema>;

const createSettingsSchema = (policy: NumberPolicy) =>
  z.object({
    closeMode: CloseModeSchema.catch("ask").default("ask"),
    /** UI language: a concrete locale, or "auto" to follow the OS/browser. */
    locale: LocalePrefSchema,
    /** Hide advanced categories/rows for a simpler first-run experience. */
    simpleMode: bool(true),
    /** custom application name; empty string uses the built-in default. */
    appName: z
      .string()
      .catch("")
      .default("")
      .transform((s) => s.slice(0, 48)),
    devEnabled: bool(false),
    devFreeInput: bool(false),
    /** write runtime logs to <userData>/logs/main.log (off by default). */
    logToFile: bool(false),
    /** time-stretch backend used when playing off-speed with pitch preserved. */
    stretchEngine: StretchEngineSchema,
    /** Retained budget (MB) for cached pitch-preserving stretch buffers. */
    stretchCacheMb: intInRange(policy, 256, 32, 4096),
    /** animate timeline zoom/pan and wheel scrolling. */
    animEnabled: bool(true),
    /** crossfade the time-ruler label set when zoom changes the tick step. */
    rulerLabelCrossfade: bool(true),
    /** fade sub-second digits in when zoom raises tick precision. */
    rulerLabelFractionFade: bool(true),
    /** fade ruler labels in and out near the viewport edges. */
    rulerEdgeFade: bool(true),
    /** crossfade ruler tick marks along with their labels. */
    rulerTickTransition: bool(true),
    /** smoothly ease the viewport while playback follow moves it. */
    followSmooth: bool(true),
    /** animate the settings panel (drawer/overlay) and other panel transitions. */
    uiMotion: bool(true),
    /** crossfade color tokens when the theme changes. */
    themeCrossfade: bool(true),
    /** animate transient surfaces (menus, toasts, panels, notes, glows). */
    menuMotion: bool(true),
    /** master switch for the checked playback beat effects. */
    beatFxMaster: bool(true),
    /** pulse the project-bar beat / overlap indicator lights. */
    beatPulse: bool(true),
    /** cap how many playback effect targets animate at once (light = fewer). */
    beatFxDensity: BeatFxDensitySchema,
    /** global animation duration tier. */
    motionSpeed: MotionSpeedSchema,
    /** OS reduce-motion handling. */
    reduceMotion: ReduceMotionSchema,
    /** overall UI zoom in percent (75–150); applied via Electron page zoom. */
    uiZoom: intInRange(policy, 100, 75, 150),
    /** text scale in percent (85–150); multiplies every UI font size. */
    uiFontScale: intInRange(policy, 100, 85, 150),
    /** global backdrop blur; off removes every blur effect in the UI. */
    uiBlur: bool(true),
    /** backdrop blur radius in px (0–24) when uiBlur is on. */
    uiBlurAmount: intInRange(policy, 3, 0, 24),
    /** global corner radius in px (0–20) applied to controls and surfaces.
     *  8 keeps the ladder on the concentric scale: badges 4–6, controls 8,
     *  menus 12, cards 16. */
    uiRadius: intInRange(policy, 8, 0, 20),
    /** shadow strength in percent (0–100); 0 = flat, 100 = heavy. */
    uiShadow: intInRange(policy, 50, 0, 100),
    /** Absolute path to a user-picked background image ("" = none). */
    backgroundImage: z
      .string()
      .catch("")
      .default("")
      .transform((s) => s.trim().slice(0, 1024)),
    /** How the background image fills the window. */
    backgroundFit: BackgroundFitSchema,
    /** Darkening overlay between the background image and the UI, in percent. */
    backgroundDim: intInRange(policy, 0, 0, 100),
    /** Gaussian blur applied to the background image, in px (0–40). */
    backgroundBlur: intInRange(policy, 0, 0, 40),
    /** Opacity of the main panel surfaces in percent (20–100); 100 = solid. */
    surfaceOpacity: intInRange(policy, 90, 20, 100),
    /** auto-hide dense beat grid lines when zoomed out to avoid slow rendering. */
    gridAutoHide: bool(true),
    /** tint each BPM segment with a theme-derived color to distinguish sections. */
    bpmSegmentColors: bool(true),
    /** BPM segment tint strength in percent (0 = structure only, 100 = strong). */
    bpmSegmentIntensity: intInRange(policy, 55, 0, 100),
    /** show a text label beside each project-bar quick-action icon. */
    quickBarLabels: bool(false),
    /** which project-bar readout chips stay visible. */
    projectBarChips: ProjectBarChipsSchema,
    /** silently check for updates on startup and notify when one is available. */
    checkUpdates: bool(true),
    /** how long the cached plugin-market index stays fresh before a refetch. */
    marketCacheTtl: MarketCacheTtlSchema,
    /** proxy source for marketplace / update network requests. */
    proxyMode: ProxyModeSchema,
    /** rewrite GitHub download URLs through a gh-proxy mirror to speed up downloads. */
    githubProxy: bool(false),
    /** gh-proxy host or base URL, e.g. "ghfast.top" or "https://ghfast.top". */
    githubProxyHost: z
      .string()
      .catch(GH_PROXY_DEFAULT_HOST)
      .default(GH_PROXY_DEFAULT_HOST)
      .transform(
        (s) => normalizeProxyHost(s.slice(0, 120)) ?? GH_PROXY_DEFAULT_HOST,
      ),
    followScroll: bool(true),
    followMode: FollowModeSchema,
    /** Beats advanced per discrete follow jump ("step" mode). */
    followStepBeats: intInRange(policy, 1, 1, 16),
    followPercent: intInRange(policy, 90, 0, 100),
    followPreset: bool(false),
    /**
     * Checked playback visual effects (see shared/beatFx.ts); absent = not
     * checked. The session master switch decides whether they render.
     */
    beatFx: z
      .record(z.string(), z.unknown())
      .catch({})
      .default({})
      .transform((o) => {
        const out: Record<string, boolean> = {};
        for (const id of BEAT_FX_IDS) {
          if (typeof o[id] === "boolean") out[id] = o[id];
        }
        return out;
      }),
    /** Settings panel layout: docked right drawer or full-screen overlay. */
    settingsLayout: z
      .enum(["drawer", "full"])
      .catch("drawer")
      .default("drawer"),
    /** Drawer width in px; 0 = auto (40% of the window). Clamped to 90vw at runtime. */
    settingsDrawerWidth: intInRange(policy, 0, 0, 4000),
    rememberWindow: bool(true),
    /** show the standalone welcome window at startup. */
    showWelcome: bool(true),
    /**
     * Hide the OS-drawn title bar and let the app render its own title bar
     * (with drag region, minimize / maximize / close buttons). Applied when
     * the main window is created; toggling recreates that window.
     */
    customTitleBar: bool(false),
    /** Show the app name beside the icon in the custom title bar. */
    titleBarShowAppName: bool(true),
    autoSave: bool(true),
    autoSaveMinutes: intInRange(policy, 5, 1, 60),
    /** default beat-grid subdivision for a newly created project (1/N). */
    defaultGridDiv: intInRange(policy, 4, 1, 64),
    /** start each session with grid snapping enabled. */
    snapByDefault: bool(true),
    /** start each session with magnet snapping enabled. */
    magnetByDefault: bool(true),
    /** magnet snap distance in screen pixels. */
    magnetThresholdPx: intInRange(policy, 9, 4, 24),
    /** which entities the magnet may snap to. */
    magnetMarkers: bool(true),
    magnetPlayhead: bool(true),
    magnetLoopEdges: bool(true),
    magnetNotes: bool(true),
    /** select a marker right after it is placed. */
    selectAfterPlace: bool(false),
    /** open the property card right after placing a marker. */
    openCardAfterPlace: bool(false),
    /** click empty lane space to seek instead of placing a point. */
    clickEmptyLaneSeeks: bool(false),
    /** start each session in quick draw/erase mode. */
    quickPlaceByDefault: bool(false),
    /** start each session with time alignment enabled. */
    timeAlignByDefault: bool(false),
    /** keyboard nudge step: follow the grid or a fixed 1/N beat subdivision. */
    nudgeStep: NudgeStepSchema,
    /** start each session with pitch-preserving speed changes. */
    pitchFollowByDefault: bool(true),
    /** default playback rate (1 = normal speed). */
    defaultRate: numInRange(policy, 1, 0.05, 4),
    /** initial timeline zoom in px per second for a new session. */
    defaultZoom: intInRange(policy, 90, 6, 4000),
    /** wheel zoom multiplier per notch (Ctrl/Cmd + wheel). */
    wheelZoomStep: numInRange(policy, 1.25, 1.05, 2),
    /** ordinary wheel moves the playhead instead of scrolling (opt-in). */
    wheelSeek: bool(false),
    /** maximum undo steps kept in memory. */
    undoLimit: intInRange(policy, 100, 20, 1000),
    /** hold Ctrl when pressing Space to play at the current rate; plain Space plays at 1x. */
    ctrlSpeedPlay: bool(false),
    /** bars of metronome count-in before playback starts (0 = disabled). */
    countInBars: intInRange(policy, 0, 0, 4),
    /** click every beat while playing, independent of marker clicks. */
    gridMetronome: bool(false),
    /** user key bindings by action id; absent = built-in default. */
    shortcuts: z
      .record(z.string(), z.string())
      .catch({})
      .default({})
      .transform((o) => {
        const out: Record<string, string> = {};
        for (const [key, value] of Object.entries(o)) {
          if (
            typeof value === "string" &&
            key.length <= 48 &&
            value.trim().length > 0 &&
            value.length <= 48
          ) {
            out[key] = value.trim();
          }
        }
        return out;
      }),
    /** decimal places kept by the "align markers" action (0–6). */
    alignDecimals: intInRange(policy, 2, 0, 6),
    /** how "align markers" rounds each beat: nearest / toward zero / away. */
    alignRounding: AlignRoundingSchema.catch("round").default("round"),
    /** optional audio file played once each time a beat marker is passed (empty = disabled). */
    metronomePath: z.string().catch("").default(""),
    /** when true the metronome tracks the master volume; when false it uses metronomeVolume. */
    metronomeFollowMaster: bool(true),
    /** independent metronome volume in percent (0–100). */
    metronomeVolume: intInRange(policy, 85, 0, 100),
    /** loudness policy when several markers share one instant. */
    beatOverlap: BeatOverlapSchema,
    /** accent clicks that land on a bar start. */
    beatAccent: bool(true),
    /** accent click gain in percent (100–200, 145 = the old fixed 1.45×). */
    beatAccentGain: intInRange(policy, 145, 100, 200),
    /** soft-limit the master mix so stacked clicks / loud music do not clip. */
    outputProtection: bool(true),
    settingsVersion: z.coerce.number().catch(0).default(0),
    /** On audio load, auto-detect BPM and apply to baseBpm (only when not locked). */
    audioAutoBpm: bool(false),
    /** On audio load, place markers at detected beats on a dedicated "auto beat" track. */
    audioAutoBeats: bool(false),
    /** On audio load, run loop detection and keep the best loop segment as a hint. */
    audioLoopDetect: bool(false),
    /** While playing, periodically refresh a live BPM readout (never modifies the project). */
    audioLiveBpm: bool(false),
    /** Compute and show a spectrum / mel spectrogram in the audio analysis panel. */
    audioSpectrum: bool(false),
    /** Show the audio analysis panel button in the top bar. */
    audioPanel: bool(false),
    /** Longest span (minutes) analysed from the start of the audio. Whole-file DSP
     *  allocates a full STFT (~O(minutes)); capping it keeps long files (DJ sets)
     *  from exhausting memory. Only the analysis window is limited; playback /
     *  waveform still use the whole track. */
    analysisWindowMinutes: intInRange(policy, 3, 1, 60),
    /** Active theme preset id (see renderer src/theme.ts). */
    themePreset: z
      .string()
      .catch("default")
      .default("default")
      .transform((s) => s || "default"),
    /** Per-token color overrides on top of the preset (token name -> hex). */
    themeOverrides: z
      .record(z.string(), z.unknown())
      .catch({})
      .default({})
      .transform((o) => {
        const out: Record<string, string> = {};
        for (const [k, v] of Object.entries(o)) {
          // Keep only plausible color literals. Tokens are resolved by name, so
          // unknown keys are inert but would otherwise pile up in settings.json.
          if (typeof v === "string" && /^#[0-9a-fA-F]{3,8}$/.test(v))
            out[k] = v;
        }
        return out;
      }),
  });

export const SettingsSchema = createSettingsSchema(STRICT_NUMBERS);
export type SettingsData = z.infer<ReturnType<typeof createSettingsSchema>>;

const FREE_SETTINGS_SCHEMA = createSettingsSchema(FREE_NUMBERS);

/** Fresh defaults (settingsVersion 0; callers may stamp SETTINGS_VERSION). */
export function defaultSettings(): SettingsData {
  return SettingsSchema.parse({});
}

/** Repair arbitrary persisted data into a complete, valid settings object. */
export function sanitizeSettings(raw: unknown): SettingsData {
  const input =
    raw && typeof raw === "object" && !Array.isArray(raw) ? raw : {};
  // free-input intentionally disables the other numeric clamps for this parse.
  // Selecting a pre-built schema avoids mutating shared state mid-parse.
  const schema =
    (input as Record<string, unknown>).devFreeInput === true
      ? FREE_SETTINGS_SCHEMA
      : SettingsSchema;
  return schema.parse(input);
}

/**
 * Apply version migrations to persisted data and return a fully parsed, repaired
 * settings object. Shared by the main and renderer processes so the migration
 * rules live in exactly one place; `changed` is true when the input was migrated
 * or its version stamped, so callers can persist the result.
 */
export function migrateSettings(raw: unknown): {
  data: SettingsData;
  changed: boolean;
} {
  const input: Record<string, unknown> =
    raw && typeof raw === "object" && !Array.isArray(raw)
      ? { ...(raw as Record<string, unknown>) }
      : {};
  let changed = false;
  const fromVersion = Number(input.settingsVersion ?? 0);

  // v1 shipped with the auto audio-analysis toggles defaulting on. Turn every
  // one of them off so residual enabled values from those early builds stop
  // auto-running on load; this matches the newer "off by default" product
  // decision. Only v1 (< 2) needs this; later versions keep the user's choice.
  if (fromVersion < 2) {
    input.audioAutoBpm = false;
    input.audioAutoBeats = false;
    input.audioLoopDetect = false;
    input.audioLiveBpm = false;
    input.audioSpectrum = false;
    input.audioPanel = false;
    changed = true;
  }
  if (fromVersion < SETTINGS_VERSION) {
    input.settingsVersion = SETTINGS_VERSION;
    changed = true;
  }
  return { data: sanitizeSettings(input), changed };
}

/**
 * Validate a settings JSON payload for import. Rejects non-objects and files
 * with no recognized keys, drops dev flags, and parses numbers with free input
 * disabled so an import cannot bypass the normal ranges.
 */
export function prepareImportedSettings(raw: unknown): SettingsData | null {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const known = new Set(Object.keys(defaultSettings()));
  if (!Object.keys(raw).some((key) => known.has(key))) return null;
  const prepared = {
    ...(raw as Record<string, unknown>),
    devEnabled: false,
    devFreeInput: false,
  };
  const { data } = migrateSettings(prepared);
  return {
    ...data,
    settingsVersion: SETTINGS_VERSION,
    devEnabled: false,
    devFreeInput: false,
  };
}
