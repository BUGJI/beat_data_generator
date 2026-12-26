/* ============================================================================
* LiquidGlassLayer —— 原版 WebGL 液态玻璃接管层 * * 设计原则（与前面几版 CSS
皮肤的根本区别）： * 1. 视觉 100% 由原版 glass-engine + components 绘制，一行
CSS 都不模拟。 * 2. 事件 100% 走原生 DOM，Vue 的 v-model / 点击逻辑零改动 ——
所以「跟手」 * 不打折；原版 physics 只负责视觉弹簧、按下形变与折射。 * 3.
折射源必须有内容：canvas 铺满最底，把原版墙纸 + 面板底色画进 sceneA， * DOM
面板背景让位（原版 .card { background: transparent } 就是这个用意）。 *
否则玻璃折射一块纯色 = 什么都没折射，必然退回「糊了一层灰」。 *
========================================================================== */
<script setup lang="ts">
import { onBeforeUnmount, onMounted, ref } from "vue";
import "./glass-base.css";

import shadersUrl from "./gl-shaders.js?url";
import engineUrl from "./glass-engine.js?url";
import physicsUrl from "./physics.js?url";
import componentsUrl from "./components.js?url";
import {
  accentRgb,
  cssRgb,
  loadGlassRuntime,
  parseCssColor,
  type GlassComponents,
  type GlassContext,
  type GlassEngineInstance,
  type RGB,
} from "./runtime";
import { createWallpaperRefresher } from "./wallpaper-refresh";
import { pickDelegatedButton } from "./button-delegate";
import { forwardContextMenu } from "./contextmenu";
import type { MorphPose } from "./menu-morph";

interface Item {
  kind: "toggle" | "slider" | "button" | "tabs";
  native: HTMLElement;
  comp: any;
  /** 渲染通道：base = 底层/顶层画布（普通界面）；tabs = 普通界面里的底部标签
   *  （画在顶层画布，宿主抬到卡片之上）；raised = 弹窗内控件（画在菜单叠加
   *  画布，压在 modal 之上）；panel = 设置面板本地画布/宿主。 */
  lane?: "base" | "tabs" | "raised" | "panel";
  /** 被滚动裁剪 / 被 modal 盖住时隐藏（不参与渲染，也不吃指针）。 */
  hidden?: boolean;
  /** 上一次从原生读到并同步过去的 aria 值。只有它变了才回写 —— 拖拽过程中
   *  原生手里还是旧值，靠状态位判断「是不是自己在拖」会在重装/丢帧时漏判，
   *  一漏判就把 thumb 硬拽回去（现象就是开关拖不动、松手弹回原位）。 */
  lastAria?: string;
  /** 上一次写入玻璃壳的几何缓存 [left, top, w, h]（避免每帧无谓写 style）。 */
  geo?: [number, number, number, number];
  /** 材质签名（按钮）：只标记「必须重建」的圆角变化。tint 材质不进签名 ——
   *  它在 drawLoop 里按类名热更新（换色不重建，保住按压弹簧 / 拖拽形变）。 */
  sig?: string;
  /** 上一次热更新时按钮的状态类组合位图（t=1/s=2/o=4/d=8）。变了才重算材质。 */
  matKey?: number;
  /** 上一次热更新时的主题 accent 引用；引用变化说明主题换了强调色。 */
  accentRef?: RGB;
  /** 是否有不透明祖先遮住底层画布（如 .editor / .prop-card），需要改画到顶层叠加画布。 */
  needsTop?: boolean;
  /** 分段器原生选项节点缓存：DOM 扫描帧刷新，避免每帧 querySelectorAll。 */
  tabNatives?: HTMLElement[];
  /** 弹窗内文字按钮（raised 通道）：原生文字色 [r,g,b]，用于 disabled 时把
   *  WebGL 文字贴图压灰。 */
  labelColor?: [number, number, number];
  /** 上一次写入的 labelColor 键（避免每帧写 opts）。 */
  labelColorKey?: string;
  off?: () => void;
}

/* 全局指针按下计数：只要有任何一次 pointerdown 还没抬起，就一律不回写。
 * 比逐元素判断可靠，也不依赖动画帧时间。 */
let pointerDowns = 0;
/** 空闲时跳过 WebGL 重绘：滚动/DOM 变化后短暂保持帧循环，其余交给弹簧动画状态。 */
const ACTIVE_AFTER_INPUT_MS = 1200;
let activeUntil = 0;
function markActive(ms = ACTIVE_AFTER_INPUT_MS): void {
  const until = performance.now() + ms;
  if (until > activeUntil) activeUntil = until;
  scheduleFrame();
}
const GLASS_DEBUG = import.meta.env.DEV;
function dangerAccent(): RGB {
  return cssRgb("--bdg-danger-rgb", [251, 113, 133]);
}

function markGlassFailed(): void {
  document.documentElement.classList.add("bdg-glass-failed");
  document.documentElement.classList.remove("bdg-glass-layer");
}

function trackGlobalPointer(): void {
  const down = () => {
    pointerDowns++;
    markActive();
  };
  const up = () => {
    pointerDowns = Math.max(0, pointerDowns - 1);
    markActive();
  };
  // 只有按住拖动期间的 pointermove 才需要唤醒帧循环；普通悬停不驱动 WebGL。
  // keydown/focusin 不产生玻璃形变（键盘切换由 MutationObserver/queueSync 触发），
  // wheel 由实际 scroll 事件触发 queueSync，避免无谓的长尾帧。
  const move = () => {
    if (pointerDowns > 0) markActive();
  };
  window.addEventListener("pointerdown", down, true);
  window.addEventListener("pointerup", up, true);
  window.addEventListener("pointercancel", up, true);
  window.addEventListener("pointermove", move, true);
  // 兜底：拖到窗口外松手、或窗口失焦时 pointerup 可能收不到，计数会卡住
  const reset = () => {
    pointerDowns = 0;
    markActive();
  };
  window.addEventListener("blur", reset, true);
  globalCleanup.push(() => {
    window.removeEventListener("pointerdown", down, true);
    window.removeEventListener("pointerup", up, true);
    window.removeEventListener("pointercancel", up, true);
    window.removeEventListener("pointermove", move, true);
    window.removeEventListener("blur", reset, true);
  });
}

const canvasEl = ref<HTMLCanvasElement | null>(null);
/* 顶层画布：同一套渲染再画一遍，但**只输出玻璃本身**（形状以外 alpha=0），
 * 所以它能压在面板 / 编辑器之上，又不会盖住文字、图标和别的 DOM。 */
const canvasTopEl = ref<HTMLCanvasElement | null>(null);
/* 菜单玻璃画布：z 介于应用面板与浮层菜单内容之间。GlisseMenu 把 morph 中的
 * surface 形状推到这里，用 WebGL 画真折射（原版 lg-glass 正是这么接管的）。 */
const canvasMenuEl = ref<HTMLCanvasElement | null>(null);
const hostEl = ref<HTMLDivElement | null>(null);
/* 普通界面里的底部标签（UiRadioGroup / LiquidBottomTabs）的命中宿主。
 * 属性卡片 z-index:20 是定位元素，会盖住 z-index:1 的 .lg-host —— 所以标签
 * 单独用一个更高的宿主（z 35：高过菜单/卡片，低于面板与 modal）。 */
const hostTabsEl = ref<HTMLDivElement | null>(null);
/* 弹窗（.mask，z 60）内控件的命中宿主：z 148，压过 modal、在 popover(150)
 * 之下；视觉由 menu 画布（z 149 的叠加输出）绘制。 */
const hostRaisedEl = ref<HTMLDivElement | null>(null);

/* 外部动态注入的玻璃面板（目前只有 Glisse 菜单）。key 用于增删，spec 每帧覆盖。
 * 每个 spec 形状：{ rect:[x,y,w,h]（视口坐标）, radii:[4], alpha, surface } */
const panelGlass = new Map<string, any>();

let engine: GlassEngineInstance | null = null;
let engineTop: GlassEngineInstance | null = null;
let engineMenu: GlassEngineInstance | null = null;
let C: GlassComponents | null = null;
let ctx: GlassContext | null = null;
/* 三个通道共用同一套引擎，只是 host / engine 组合不同：
 *  ctx     底层 + 顶层画布（普通按钮/开关/滑块）
 *  ctxTabs 底层 + 顶层画布、宿主抬到 z 35（TimelinePropCard 里的底部标签）
 *  ctxRaised 菜单叠加画布 engineMenu、宿主 z 148（弹窗里的标签/开关） */
let ctxTabs: GlassContext | null = null;
let ctxRaised: GlassContext | null = null;
/* 设置面板内的控件单独走「面板本地」引擎：画布/宿主挂在 .settings-panel
 * 里面，继承面板的 transform / opacity / 裁切，避免全屏固定层在面板动画时
 * 漂移或盖住面板。 */
let engineSettings: GlassEngineInstance | null = null;
let ctxSettings: GlassContext | null = null;
let settingsPanelEl: HTMLElement | null = null;
let settingsCanvasEl: HTMLCanvasElement | null = null;
let settingsHostEl: HTMLDivElement | null = null;
let settingsW = 0;
let settingsH = 0;
let settingsDpr = 0;
let raf = 0;
let wallpaperW = 0;
let wallpaperH = 0;
let appearanceTimer = 0;
let items: Item[] = [];
let ro: ResizeObserver | null = null;
let mo: MutationObserver | null = null;
let installTimer = 0;
let disposed = false;
/** MutationObserver / resize 弄脏后，下一帧才需要重新 getComputedStyle 校验按钮圆角。 */
let domStyleDirty = true;

const globalCleanup: Array<() => void> = [];

/* ------------------------------------------------------------------ 工具 */

/* 需要由 canvas 接管底色的面板：DOM 背景必须透明，否则会盖在玻璃上面。
 * 顺序 = 绘制顺序，先画的不透明底，后画的叠上去。 */
const PANELS = ["header.topbar", ".projectbar", ".sidebar", ".transport"];

/* 浮在走带栏上方的「chrome」：编辑器区与它底部的状态条。
 * 这两块都是「定位元素 + 不透明底色」，绝对定位画在画布之上 —— 把按钮往上
 * 一拖，玻璃先被 .editor 的底色整块切掉，而图标是 DOM 节点反而浮在上面，
 * 看着就是「玻璃被挡住、图标在上层」。
 * 这两块只作为「折射底」参与画布合成，DOM 底色一点不动（顶层画布负责把玻璃
 * 重新画到它们之上，见 cloneForTop / applyClip）。 */
const CHROME = [".editor", ".editor-statusbar"];
let chromeInfo = new WeakMap<HTMLElement, [number, number, number, number]>();
function invalidateChrome(): void {
  // Theme / background changes invalidate the cached opaque chrome colours.
  chromeInfo = new WeakMap();
}

/* 控件祖先里如果有不透明底色（alpha >= 0.5），底层画布（z-index:-1）会被
 * 整块盖住，玻璃只能画到顶层叠加画布。判断结果按祖先节点缓存（同一次扫描
 * 内多个控件共用整条祖先链的 getComputedStyle）；绝大多数控件（顶栏/走带栏/
 * 侧栏/播放栏）祖先全部透明，只在底层画一次，不再双画布重复渲染。 */
const OPAQUE_ANCESTOR_ALPHA = 0.5;
function opaqueAncestors(
  native: HTMLElement,
  cache: Map<HTMLElement, boolean>,
): boolean {
  let el = native.parentElement;
  while (el && el !== document.body && el !== document.documentElement) {
    let opaque = cache.get(el);
    if (opaque === undefined) {
      const cs = getComputedStyle(el);
      const bg = parseCssColor(cs.backgroundColor);
      opaque =
        bg[3] >= OPAQUE_ANCESTOR_ALPHA ||
        (cs.backgroundImage !== undefined &&
          cs.backgroundImage !== "" &&
          cs.backgroundImage !== "none");
      cache.set(el, opaque);
    }
    if (opaque) return true;
    el = el.parentElement;
  }
  return false;
}

function panelElements(): any[] {
  const host = hostEl.value;
  if (!host) return [];
  const hostRect = host.getBoundingClientRect();
  const out: any[] = [];
  // 主题面板色每帧只读一次（透明面板会退回它），不要每个面板各读一次 CSS 变量。
  const fallbackPanel = cssRgb("--bdg-panel-rgb", [19, 19, 22]);
  for (const sel of PANELS) {
    const el = document.querySelector<HTMLElement>(sel);
    if (!el) continue;
    const r = el.getBoundingClientRect();
    if (r.width < 2 || r.height < 2) continue;
    const bg = getComputedStyle(el).backgroundColor;
    const c = parseCssColor(bg);
    // DOM 已经透明时取不到色，退回到主题面板色
    const base: [number, number, number, number] =
      c[3] > 0.01 ? c : [...fallbackPanel, 1];
    /* 面板保持半透明：玻璃是折射材料，底下如果是纯色，lens 把纯色挤过来还是
     * 纯色 —— 圆盘只会是一块均匀的灰。留一点墙纸的明暗透上来，玻璃边缘才有
     * 明暗层次，这也是原版「面板是半透明叠在墙纸上」的原因。 */
    const color: [number, number, number, number] = [
      base[0],
      base[1],
      base[2],
      0.86,
    ];
    out.push({
      type: "solid",
      z: -10,
      rect: [r.left - hostRect.left, r.top - hostRect.top, r.width, r.height],
      radii: [0, 0, 0, 0],
      color,
    });
  }

  for (const sel of CHROME) {
    for (const el of Array.from(document.querySelectorAll<HTMLElement>(sel))) {
      const r = el.getBoundingClientRect();
      if (r.width < 2 || r.height < 2) continue;
      let info = chromeInfo.get(el);
      if (!info) {
        info = parseCssColor(getComputedStyle(el).backgroundColor);
        chromeInfo.set(el, info);
      }
      if (info[3] > 0.004) {
        out.push({
          type: "solid",
          z: -9, // 面板之后（-10）、玻璃之前（10/11）
          rect: [
            r.left - hostRect.left,
            r.top - hostRect.top,
            r.width,
            r.height,
          ],
          radii: [0, 0, 0, 0],
          color: info,
        });
      }
    }
  }
  return out;
}

/* reka 把 role="slider" 和 aria-valuenow/min/max 放在内层 thumb 上，root
 * （就是带 .liquid-slider 的那个 span）身上一个都没有。之前直接读 root，
 * 拿到 null → 玻璃滑块初值永远是 min，音量明明是满的却画在 0 位。 */
function ariaOwner(el: HTMLElement): HTMLElement {
  if (el.hasAttribute("aria-valuenow") || el.getAttribute("role") === "slider")
    return el;
  return (
    el.querySelector<HTMLElement>('[role="slider"], [aria-valuenow]') || el
  );
}

/* ------------------------------------------------------------ 安装控件 */

function disposeItem(it: Item): void {
  try {
    it.off && it.off();
    if (it.comp?.destroy) it.comp.destroy();
    else it.comp?.el?.remove();
    it.native.classList.remove(
      "liquid-native-hidden",
      "liquid-native-ghost",
      "liquid-css-glass",
    );
    it.native.style.removeProperty("background");
    it.native.style.removeProperty("background-color");
    it.native.style.removeProperty("border-color");
    it.native.style.removeProperty("box-shadow");
    /* 被浮卡盖住时 layoutGlass 会把原生按钮 visibility 置 hidden；弹窗文字按钮
     * 会把 color 置 transparent。控件卸载时必须一并清掉，否则原生控件永久消失。 */
    it.native.style.removeProperty("visibility");
    it.native.style.removeProperty("color");
    it.native.style.removeProperty("transform");
    it.native.classList.remove("liquid-morph-owned", "liquid-morph-rebound");
    delete (it.native as unknown as Record<string, unknown>)
      .__bdgLiquidMorphPose;
  } catch {
    /* noop */
  }
}

function clearItems(): void {
  if (mo) mo.disconnect();
  for (const it of items) disposeItem(it);
  items = [];
  for (const h of [hostEl.value, hostTabsEl.value, hostRaisedEl.value]) {
    if (h) h.innerHTML = "";
  }
}

function install(): void {
  try {
    installInner();
  } catch (e) {
    domStyleDirty = true;
    console.error("[glass] install failed", e);
    window.__glassLastError = String((e as any)?.stack || e);
  }
}

function installInner(): void {
  const host = hostEl.value;
  if (!host) {
    (window as any).__glassWhy = "no host";
    return;
  }
  if (!C) {
    (window as any).__glassWhy = "no C";
    return;
  }
  if (!ctx) {
    (window as any).__glassWhy = "no ctx";
    return;
  }
  /* 注意：不要在这里 disconnect 观察器 —— watchDom 在 boot 里一次性建立，
   * 这里断掉的话之后再新增的弹窗控件永远不会触发即时安装（只剩节流兜底）。 */

  /* 增量安装：只清掉「确实失效」的旧条目，其余组件实例原样保留。
   *
   * 之前是无条件清空全部再重装。代价是：只要有一只按钮的类名变了（切换导出
   * 格式会让一排 radio 按钮重渲染、加号菜单展开会让 .add-btn 亮起），整屏按钮
   * 的玻璃壳就全部销毁重建 —— 重建期间画面上没有玻璃（表现为「按钮消失」），
   * 重装完材质也可能落到旧档（「再出现就变成普通按钮」）。更隐蔽的是
   * InteractiveHighlight 的按压弹簧、拖拽位移全部归零：用户按住拖出形变、
   * 松手时弹簧本该欠阻尼回弹，重建后从零开始，玻璃直接瞬移回原位。
   *
   * 现在保留 still-valid 的条目：判据是「原生元素还连着、且内部子节点数没变
   * （分段器 count 对得上）」。失效的才 off + 移除组件 el。 */
  const keep: Item[] = [];
  for (const it of items) {
    const alive = it.native.isConnected;
    const tabsOk =
      it.kind !== "tabs" ||
      it.native.querySelectorAll(".liquid-tab-native").length ===
        it.comp?.count;
    // 圆角/类名变化的按钮需要重建（构造时固化的 radius 跟着变）；
    // 之前 keep 无条件保留旧条目，导致签名不符时每帧都触发 install 死循环。
    const sigOk = it.kind !== "button" || buttonSig(it.native) === it.sig;
    if (alive && tabsOk && sigOk) {
      keep.push(it);
    } else {
      disposeItem(it);
    }
  }
  items = keep;
  ensureSettingsLayer();
  /* 已安装的原生元素集合：安装循环里跳过它们，避免同一元素装两套玻璃壳。 */
  const installed = new Set<HTMLElement>(items.map((it) => it.native));
  const accentBase = accentRgb();
  const opaqueCache = new Map<HTMLElement, boolean>();
  const needsTopLayer = (el: HTMLElement) => opaqueAncestors(el, opaqueCache);

  const now = performance.now();
  /* 「浮层容器」里的控件走 raised 通道：宿主压在容器之上，画面由 menu 叠加
   * 画布绘制（z 149）。只有真正的模态弹窗 .mask 需要 —— 它自己 z 60、且被
   * .mask 的遮罩盖住整个界面。
   *
   * 属性浮卡（.prop-card，z 20）不要走 raised：卡片里的控件原本就在 tabs
   * 通道（.lg-host-tabs z 35 / 顶层画布 z 25），本来就画在卡片之上；改成
   * raised 后会逼着卡片自己也抬到 149 以上，卡片反而把玻璃画布压在下面，
   * 结果「卡片里啥都没有」。 */
  const isRaised = (el: HTMLElement) => !!el.closest(".mask") && !!ctxRaised;

  /* ---------------- Button ---------------- */
  const btns = Array.from(
    document.querySelectorAll<HTMLElement>(
      "button.liquid-glass, button.liquid-tinted, button.liquid-tinted-soft, button.liquid-btn",
    ),
  );
  for (const native of btns) {
    if (
      hostEl.value?.contains(native) ||
      hostTabsEl.value?.contains(native) ||
      hostRaisedEl.value?.contains(native) ||
      settingsHostEl?.contains(native)
    )
      continue;
    /* 增量安装：这个原生元素上一轮已经装好玻璃壳，跳过（保住按压弹簧状态）。 */
    if (installed.has(native)) continue;
    /* 属性浮卡（.prop-card，z 20）里的普通按钮继续走 CSS 玻璃（z 冲突见下）；
     * 删除按钮（.liquid-btn-danger）和圆形按钮（.liquid-card-circle）例外，
     * 它们现在由浮卡不建立堆叠上下文的方式走 WebGL。
     * 弹窗（.mask）里的「图标按钮」（无文字，如关闭 X）若有 data-liquid-icon
     * 也走 WebGL（图标/玻璃都画在 menu 叠加画布上）；既无文字也无图标的按钮
     * 才退回 CSS 玻璃。有文字的弹窗按钮走 raised 通道的真正 LiquidButton。 */
    const inMask = !!native.closest(".mask");
    const labelText = (native.textContent || "").replace(/\s+/g, " ").trim();
    const liquidIcon = native.dataset.liquidIcon || "";
    const inPropCard = !!native.closest(".prop-card");
    const allowPropCardButton =
      inPropCard &&
      (native.classList.contains("liquid-btn-danger") ||
        native.classList.contains("liquid-card-circle"));
    if (
      (inPropCard && !allowPropCardButton) ||
      (inMask && !labelText && !liquidIcon)
    ) {
      /* 只在确实需要时才动 class：这里每帧都会跑到，无条件 add/remove 会让
       * MutationObserver 每帧收到一次 "class 变了"，又触发一次同步 —— 死循环，
       * 渲染进程内存一路涨到 900MB 然后整窗卡死。 */
      if (!native.classList.contains("liquid-css-glass")) {
        native.classList.add("liquid-css-glass");
      }
      if (native.classList.contains("liquid-native-hidden")) {
        native.classList.remove("liquid-native-hidden");
      }
      continue;
    }
    /* 上一轮同步过去的形变会污染测量：getBoundingClientRect 把 transform 算进去，
     * 不清掉的话每次重装矩形都会缩小一圈，按钮越装越小。 */
    native.style.transform = "";
    const r = native.getBoundingClientRect();
    if (r.width < 4 || r.height < 4) continue;

    const tinted =
      native.classList.contains("liquid-tinted") ||
      native.classList.contains("liquid-btn-solid");
    /* 淡 accent 档：.add-btn / .note-btn 原本是 accent 14% 的薄填充，不是实心
     * 按钮。给它们走 0.75 的 Tinted 材质会变成一块高饱和蓝方块 —— 24px 的
     * 面积本来就小，同样的 alpha 看着比 48px 按钮实得多。 */
    const tintSoft = native.classList.contains("liquid-tinted-soft");
    /* 激活态（.liquid-on）：开关式图标按钮 / 加号按钮选中的那一颗，用淡一档的
     * accent tint —— 与 .icon-btn.on / .add-btn.on 原本的 0.16~0.28 填充对齐，
     * 不能和实心主按钮一样铺满 0.75。 */
    const on = native.classList.contains("liquid-on");
    /* danger 变体（danger / 删除 这类按钮）走同一套 Tinted Liquid Button，
     * 只把 tint 换成 --bdg-danger-rgb —— 参考页的橙色那颗也是这个做法。 */
    const isDanger = native.classList.contains("liquid-btn-danger");
    const accent = isDanger ? dangerAccent() : accentBase;
    /** 渲染通道：tint 的实心程度要按通道区分（弹窗内没有可折射的内容）。 */
    const lane =
      native.closest(".settings-panel") && ctxSettings
        ? "panel"
        : isRaised(native)
          ? "raised"
          : "base";
    const mat = buttonMaterial(
      native,
      r,
      lane,
      accent,
      tinted,
      tintSoft,
      on,
      isDanger,
    );
    /* 自带圆角的按钮（.icon-btn / .add-btn 是 8px 方角，.menu-btn 是胶囊）：
     * 读原生 border-radius，玻璃壳照抄，否则玻璃圆、图标底方，像两层叠着。 */
    const radiusRaw = parseFloat(getComputedStyle(native).borderTopLeftRadius);
    const useCtx =
      lane === "raised" ? ctxRaised : lane === "panel" ? ctxSettings : ctx;
    const LiquidButton = C?.LiquidButton;
    if (!useCtx || !LiquidButton) continue;
    const hostRect = useCtx.host.getBoundingClientRect();
    /* 弹窗文字按钮：文字交给 LiquidButton 的 WebGL label 贴图（参考页做法），
     * 颜色/字号读原生 computed；圆角按参考默认胶囊（min(w,h)/2）。 */
    let labelColor: [number, number, number] | undefined;
    let textColorHex = "#ffffff";
    let fontSize = 13;
    if (inMask) {
      const cs = getComputedStyle(native);
      const c = parseCssColor(cs.color);
      labelColor = [c[0], c[1], c[2]];
      const hex2 = (v: number) =>
        Math.max(0, Math.min(255, Math.round(v * 255)))
          .toString(16)
          .padStart(2, "0");
      textColorHex = "#" + hex2(c[0]) + hex2(c[1]) + hex2(c[2]);
      fontSize = parseFloat(cs.fontSize) || 13;
    }
    const comp = new LiquidButton(useCtx, {
      label: inMask ? labelText : "",
      icon: liquidIcon || null,
      iconSize:
        parseFloat(
          getComputedStyle(native).getPropertyValue("--liquid-icon-size"),
        ) || undefined,
      height: Math.round(r.height),
      fontSize,
      padH: 0,
      textColor: inMask ? textColorHex : "#ffffff",
      tint: mat.tint,
      /* 参考页 Tinted Liquid Button 是胶囊形（radius = min(w,h)/2，两端全圆）。
       * 之前这里抄了原生 rounded-ui 的 8px 方角 —— 蓝底 tint 一叠上去就是
       * 「圆角矩形蓝块」，和参考页的圆边胶囊不一样（用户反馈）。所以实心
       * tinted 按钮统一走胶囊；其余按钮（图标方键 / 组内项）仍照抄原圆角。 */
      radius: inMask
        ? null
        : tinted
          ? null
          : Number.isFinite(radiusRaw) && radiusRaw > 0
            ? radiusRaw
            : null,
      /* 原版暗色主题的按钮表面是白色低透明度（drawRect(White @ ~10%)）。
       * 不给这一层，玻璃折射的就是一片纯深色 —— 圆盘整个黑掉、边缘高光也
       * 压不出来。亮色主题下靠墙纸本身够亮可以省掉，深色不行。 */
      surfaceColor: mat.surfaceColor,
      /* 关键：原版 LiquidButton 自带 InteractiveHighlight —— 按下缩放到
       * 1 + 4dp/height、跟随手指位移、松手欠阻尼弹簧回中；还有 bindDrag 的
       * layerBlock 平移。这些全部由组件内部的 pointer 监听驱动，所以玻璃层
       * 必须自己吃指针（css 里 .lg-button 是 pointer-events:auto），
       * 点击再转给原生按钮，Vue 的点击逻辑一行不改。 */
      isInteractive: !native.classList.contains("liquid-passive"),
      z: 10,
      onClick: (e?: MouseEvent) => {
        const delegate = native.dataset.liquidDelegate;
        if (delegate) {
          const group = native.parentElement;
          const target = group
            ? pickDelegatedButton(
                group.querySelectorAll<HTMLElement>(delegate),
                e?.clientX,
                e?.clientY,
              )
            : null;
          target?.click();
          return;
        }
        native.click();
      },
    });
    attachHoverForward(comp.el as HTMLElement, native);
    /* The engine clone receives the pointer; forward contextmenu back to the
     * hidden native trigger so existing right-click handlers (e.g. the FX
     * quick button's "right-click checks effects") keep working. */
    forwardContextMenu(comp.el as HTMLElement, native);
    /* GlisseMenu's close rebound hands an optional 2D push pose to the engine
     * so the WebGL glass and the native icon rebound together (no detached
     * icon, no bbox-tracked glass stepping). Mask buttons draw their own
     * label/icon texture, so they keep the native CSS rebound fallback. */
    if (!inMask) {
      (native as unknown as Record<string, unknown>).__bdgLiquidMorphPose = (
        pose: MorphPose | null,
      ) => {
        (comp as unknown as { _morphPose: MorphPose | null })._morphPose = pose;
        /* GlisseMenu's spring calls this once per frame and queues its own
         * render; don't extend the WebGL active window past the rebound. */
        queueSync(0);
      };
    }
    comp.el.style.left = Math.round(r.left - hostRect.left) + "px";
    comp.el.style.top = Math.round(r.top - hostRect.top) + "px";
    comp.el.style.width = Math.round(r.width) + "px";
    comp.el.style.height = Math.round(r.height) + "px";
    comp.el.style.padding = "0";
    comp.el.style.minWidth = "0";
    if (native.classList.contains("liquid-passive")) {
      comp.el.style.pointerEvents = "none";
    }
    native.classList.remove("liquid-css-glass");
    native.classList.add("liquid-native-hidden");
    /* Tailwind v4 把工具类放进 @layer，unlayered 的 !important 在层叠里并不
     * 总是赢过它，所以底色改用内联样式清掉 —— 内联永远在样式表之上。
     * Menu triggers are an exception: GlisseMenu temporarily restores their
     * original CSS glass during its own morph / close rebound, so their
     * material is controlled by stylesheet classes instead of inline styles. */
    if (native.dataset.liquidMorph === undefined) {
      native.style.setProperty("background", "transparent", "important");
      native.style.setProperty("background-color", "transparent", "important");
      native.style.setProperty("border-color", "transparent", "important");
      native.style.setProperty("box-shadow", "none", "important");
    }
    /* 弹窗文字按钮：原生文字/图标藏起来（视觉由 WebGL 玻璃 + label 贴图画），
     * 原生节点保留在 DOM 里给 comp 的 click 转发。 */
    if (inMask) {
      native.style.setProperty("color", "transparent", "important");
    }

    const it: Item = {
      kind: "button",
      native,
      comp,
      lastAria: "",
      lane,
      sig: buttonSig(native),
      matKey:
        (tinted ? 1 : 0) |
        (tintSoft ? 2 : 0) |
        (on ? 4 : 0) |
        (isDanger ? 8 : 0),
      accentRef: accentBase,
      labelColor,
      needsTop: lane === "base" && needsTopLayer(native),
    };
    items.push(it);
  }

  /* ---------------- Toggle ---------------- */
  const toggles = Array.from(
    document.querySelectorAll<HTMLElement>(".liquid-switch"),
  );
  for (const native of toggles) {
    if (
      hostEl.value?.contains(native) ||
      hostTabsEl.value?.contains(native) ||
      hostRaisedEl.value?.contains(native) ||
      settingsHostEl?.contains(native)
    )
      continue;
    if (installed.has(native)) continue;
    const r = native.getBoundingClientRect();
    if (r.width < 4 || r.height < 4) continue;

    const on = native.getAttribute("aria-checked") === "true";
    /* 非弹窗开关走 tabs 宿主（z 35）而不是 base 宿主（z 1）：属性浮卡
     * .prop-card 是 z 20 的定位元素，会把 z 1 宿主里的 .lg-toggle 压住 ——
     * 玻璃视觉画在顶层画布（z 25）看得见，但指针命中全被浮卡截走，开关点不动。 */
    const lane =
      native.closest(".settings-panel") && ctxSettings
        ? "panel"
        : isRaised(native)
          ? "raised"
          : "tabs";
    const useCtx =
      lane === "raised" ? ctxRaised : lane === "panel" ? ctxSettings : ctxTabs;
    const LiquidToggle = C?.LiquidToggle;
    if (!useCtx || !LiquidToggle) continue;
    const hostRect = useCtx.host.getBoundingClientRect();
    // 原版 Toggle 固定 64×28（track 64、thumb 40×24、padding 2、dragWidth 20）
    const comp = new LiquidToggle(useCtx, {
      selected: on,
      width: 64,
      z: 11,
      /* 原版演示里开关有两种放法：裸放在页面壁纸上（backdrop = 场景），
       * 和放在卡片里（backdrop = 卡片自己的不透明白底）。BDG 的开关坐在走带栏
       * 这块「卡片」上，深色主题下等价于卡片底的就是面板色 —— 不给这一层，
       * 按下放大后玻璃球内部折射到的是面板外的黑壁纸，看上去就是一个黑洞。 */
      inCard: true,
      cardColor: [...cssRgb("--bdg-panel-rgb", [19, 19, 22]), 1],
      /* 拖 thumb（超过 touch slop）或点轨道都会走到这里。状态以玻璃侧为准，
       * 再让原生跟上：reka 的 SwitchRoot 是 click 切换，判反了才补一次。 */
      onChange: (v: boolean) => {
        const cur = native.getAttribute("aria-checked") === "true";
        if (cur !== v) native.click();
      },
    });
    const top = Math.round(r.top - hostRect.top + (r.height - 28) / 2);
    const left = Math.round(r.left - hostRect.left + (r.width - 64) / 2);
    comp.el.style.left = left + "px";
    comp.el.style.top = top + "px";
    native.classList.add("liquid-native-ghost");

    const it: Item = {
      kind: "toggle",
      native,
      comp,
      lastAria: String(on),
      lane,
      needsTop: lane === "tabs" && needsTopLayer(native),
    };
    items.push(it);
  }

  /* ---------------- Slider ---------------- */
  const sliders = Array.from(
    document.querySelectorAll<HTMLElement>(".liquid-slider"),
  );
  for (const native of sliders) {
    if (
      hostEl.value?.contains(native) ||
      hostTabsEl.value?.contains(native) ||
      hostRaisedEl.value?.contains(native) ||
      settingsHostEl?.contains(native)
    )
      continue;
    if (installed.has(native)) continue;
    const r = native.getBoundingClientRect();
    if (r.width < 8 || r.height < 4) continue;

    const owner = ariaOwner(native);
    const min = parseFloat(owner.getAttribute("aria-valuemin") || "0");
    const max = parseFloat(owner.getAttribute("aria-valuemax") || "1");
    const val = parseFloat(owner.getAttribute("aria-valuenow") || String(min));
    // 同 Toggle：走 tabs 宿主，浮卡内的滑块才能拿到指针
    const lane =
      native.closest(".settings-panel") && ctxSettings
        ? "panel"
        : isRaised(native)
          ? "raised"
          : "tabs";
    const useCtx =
      lane === "raised" ? ctxRaised : lane === "panel" ? ctxSettings : ctxTabs;
    const LiquidSlider = C?.LiquidSlider;
    if (!useCtx || !LiquidSlider) continue;
    const hostRect = useCtx.host.getBoundingClientRect();
    const comp = new LiquidSlider(useCtx, {
      min,
      max,
      value: val,
      width: Math.round(r.width),
      z: 11,
      /* 原版 LiquidSlider 的物理全在 thumb 的 bindDrag 上：拖动时 thumb 放大
       * 1.5×、按速度拉长（velocityStretch /10）、松手弹簧归位。值算好后经
       * lg-value 通道回写 Vue（reka 的 pointer 链路会被玻璃层的
       * setPointerCapture 抢掉，不能靠转发事件）。 */
      onChange: (v: number) => {
        native.dispatchEvent(
          new CustomEvent("lg-value", { detail: v, bubbles: true }),
        );
      },
      onCommit: (v: number) => {
        native.dispatchEvent(
          new CustomEvent("lg-commit", { detail: v, bubbles: true }),
        );
      },
    });
    comp.el.style.left = Math.round(r.left - hostRect.left) + "px";
    comp.el.style.top =
      Math.round(r.top - hostRect.top + (r.height - 24) / 2) + "px";
    comp.el.style.width = Math.round(r.width) + "px";
    native.classList.add("liquid-native-ghost");

    const it: Item = {
      kind: "slider",
      native,
      comp,
      lastAria: String(val),
      lane,
      needsTop: lane === "tabs" && needsTopLayer(native),
    };
    items.push(it);
  }

  /* ---------------- BottomTabs（UiRadioGroup 等 .liquid-tabs） ---------------- */
  const tabsRoots = Array.from(
    document.querySelectorAll<HTMLElement>(".liquid-tabs"),
  );
  for (const native of tabsRoots) {
    if (
      hostEl.value?.contains(native) ||
      hostTabsEl.value?.contains(native) ||
      hostRaisedEl.value?.contains(native) ||
      settingsHostEl?.contains(native)
    )
      continue;
    if (installed.has(native)) continue;
    const opts = Array.from(
      native.querySelectorAll<HTMLElement>(".liquid-tab-native"),
    );
    if (!opts.length) continue;
    native.style.transform = "";
    const r = native.getBoundingClientRect();
    if (r.width < 8 || r.height < 4) continue;

    const labels = opts.map(
      (o) => o.dataset.label || (o.textContent || "").trim(),
    );
    /* 内联分段 = 用户程序 app.js mkSeg：textOnly=true（纯文字、不画图标）。
     * 原生 DOM 里的 lucide 图标仅剩语义，玻璃贴图不画（UiRadioGroup 已 display:none）。 */
    const textOnly = true;
    const icons = textOnly
      ? labels.map(() => null)
      : opts.map((o) => iconDataUrl(o));
    const sel = Math.max(
      0,
      opts.findIndex((o) => o.getAttribute("aria-checked") === "true"),
    );
    const lane =
      native.closest(".settings-panel") && ctxSettings
        ? "panel"
        : isRaised(native)
          ? "raised"
          : "tabs";
    const useCtx =
      lane === "raised" ? ctxRaised : lane === "panel" ? ctxSettings : ctxTabs;
    const LiquidBottomTabs = C?.LiquidBottomTabs;
    if (!useCtx || !LiquidBottomTabs) continue;
    const hostRect = useCtx.host.getBoundingClientRect();
    const comp = new LiquidBottomTabs(useCtx, {
      count: labels.length,
      selected: sel,
      z: 12,
      /* bar 高度按原生实测传入（内联分段 44px，UiRadioGroup 与用户程序 mkSeg 一致） */
      barH: Math.round(r.height),
      textOnly,
      tabs: labels.map((label, i) => ({ label, icon: icons[i] || null })),
      onChange: (idx: number) => {
        const cur = native.querySelectorAll<HTMLElement>(".liquid-tab-native");
        cur[idx]?.click();
      },
    });
    comp.el.style.left = Math.round(r.left - hostRect.left) + "px";
    comp.el.style.top = Math.round(r.top - hostRect.top) + "px";
    comp.el.style.width = Math.round(r.width) + "px";
    native.classList.add("liquid-native-ghost");
    /* 原生根节点在弹窗滚动 / 被 modal 盖住时要藏起来 —— ghost 只让容器透明，
     * 但滚出视口时仍要隐藏，否则画布会把它画在面板外面。 */
    items.push({
      kind: "tabs",
      native,
      comp,
      lastAria: String(sel),
      lane,
      hidden: false,
      needsTop: lane === "tabs" && needsTopLayer(native),
      tabNatives: opts,
    });
  }

  // 重装由帧循环里的 ensureInstalled() 负责，这里不再挂 MutationObserver
  void now;
  (window as any).__glassItems = items.length;
}

/* 把原生选项按钮里的 lucide <svg> 串成 data URL：白色描边、24×24 视图框，
 * 供组件画进 WebGL 文字贴图（同样走 img-src data:）。没有图标返回 null。 */
function iconDataUrl(btn: HTMLElement): string | null {
  const svg = btn.querySelector<SVGSVGElement>("svg");
  if (!svg) return null;
  const clone = svg.cloneNode(true) as SVGSVGElement;
  clone.setAttribute("xmlns", "http://www.w3.org/2000/svg");
  clone.setAttribute("width", "24");
  clone.setAttribute("height", "24");
  clone.setAttribute("stroke", "#ffffff");
  if (
    !clone.getAttribute("fill") ||
    clone.getAttribute("fill") === "currentColor"
  ) {
    clone.setAttribute("fill", "none");
  }
  clone.querySelectorAll("[stroke]").forEach((n) => {
    if (n.getAttribute("stroke") === "currentColor")
      n.setAttribute("stroke", "#ffffff");
  });
  const xml = new XMLSerializer().serializeToString(clone);
  return "data:image/svg+xml;charset=utf-8," + encodeURIComponent(xml);
}

/* 原生 → 原版视觉 的状态同步。读 aria 属性，不动 Vue。
 * 只在「原生 aria 值相对上次同步发生了变化」时回写：
 * 拖拽中 onChange 已经把新值写回 Vue，aria 会跟着变；此时再把玻璃拉到
 * 同一个值上是空操作，不会和原版物理抢方向。外部（快捷键、预设、重置）
 * 改动值时 aria 才会变，这时才需要把玻璃追过去。 */
function syncFromNative(): boolean {
  if (pointerDowns > 0) return false;
  const now = performance.now();
  let changed = false;
  for (const it of items) {
    if (it.kind === "button") continue;
    try {
      if (it.kind === "toggle") {
        const raw = String(it.native.getAttribute("aria-checked") === "true");
        if (raw === it.lastAria) continue;
        it.lastAria = raw;
        changed = true;
        it.comp.setSelected(raw === "true", now);
      } else if (it.kind === "tabs") {
        const opts =
          it.tabNatives ??
          it.native.querySelectorAll<HTMLElement>(".liquid-tab-native");
        let idx = 0;
        for (let i = 0; i < opts.length; i++) {
          if (opts[i].getAttribute("aria-checked") === "true") {
            idx = i;
            break;
          }
        }
        const raw = String(idx);
        if (raw === it.lastAria) continue;
        it.lastAria = raw;
        changed = true;
        it.comp.setSelected(idx, now);
      } else {
        const owner = ariaOwner(it.native);
        const raw = String(owner.getAttribute("aria-valuenow") || "");
        if (raw === it.lastAria) continue;
        const v = parseFloat(raw);
        if (!Number.isFinite(v)) continue;
        it.lastAria = raw;
        changed = true;
        it.comp.setValue(v, now);
      }
    } catch {
      /* noop */
    }
  }
  return changed;
}

/* --------------------------------------------------------------- 渲染 */

/* which："base" 底层画布、"top" 顶层叠加画布、"all" 只给调试 dump 用（画在
 * 底层引擎上）。普通控件只画一次，不再在两个画布上各画一遍。 */
function collect(which: "all" | "base" | "top" = "all"): any[] {
  const els: any[] = panelElements();
  for (const it of items) {
    if (it.hidden || it.lane === "raised" || it.lane === "panel") continue;
    if (which !== "all" && !!it.needsTop !== (which === "top")) continue;
    try {
      if (it.comp.buildRender) els.push(...it.comp.buildRender());
    } catch (e) {
      console.error("[glass] buildRender", e);
    }
  }
  // 原版 app.js：小的先画 -> 后画的能折射到先画的
  els.forEach((e, i) => {
    e.__ord = i;
  });
  els.sort((a, b) => (a.z || 0) - (b.z || 0) || a.__ord - b.__ord);
  return els;
}

/* 顶层叠加画布这一帧是否有需要画的控件（隐藏/弹窗/面板通道除外）。 */
function hasTopLayerItems(): boolean {
  for (const it of items) {
    if (
      it.needsTop &&
      !it.hidden &&
      it.lane !== "raised" &&
      it.lane !== "panel"
    )
      return true;
  }
  return false;
}

/* 弹窗内控件（raised 通道）的元素表：只画在 menu 叠加画布上。 */
function collectRaised(): any[] {
  const els: any[] = [];
  for (const it of items) {
    if (it.hidden || it.lane !== "raised") continue;
    try {
      if (it.comp.buildRender) els.push(...it.comp.buildRender());
    } catch (e) {
      console.error("[glass] buildRender raised", e);
    }
  }
  els.forEach((e, i) => {
    e.__ord = i;
  });
  els.sort((a, b) => (a.z || 0) - (b.z || 0) || a.__ord - b.__ord);
  return els;
}

/* 设置面板内控件（panel 通道）的元素表：画在面板本地画布上。 */
function collectPanelLane(): any[] {
  const els: any[] = [];
  for (const it of items) {
    if (it.hidden || it.lane !== "panel") continue;
    try {
      if (it.comp.buildRender) els.push(...it.comp.buildRender());
    } catch (e) {
      console.error("[glass] buildRender panel", e);
    }
  }
  els.forEach((e, i) => {
    e.__ord = i;
  });
  els.sort((a, b) => (a.z || 0) - (b.z || 0) || a.__ord - b.__ord);
  return els;
}

/* 外部注入的浮层玻璃（Glisse 菜单 surface）。转成引擎的 glass 元素，走与原版
 * lg-glass 完全相同的 lens/blur/surface/色散路径。坐标已是视口坐标，host 是
 * fixed inset:0，所以直接可用。morph 的椭圆形圆角取四角近似值。 */
function collectPanelGlass(): any[] {
  const out: any[] = [];
  for (const [key, spec] of panelGlass) {
    if (
      !spec ||
      spec.alpha <= 0.001 ||
      !spec.rect ||
      spec.rect[2] < 2 ||
      spec.rect[3] < 2
    )
      continue;
    const [x, y, w, h] = spec.rect;
    const rad = spec.radii || [20, 20, 20, 20];
    const k = Math.min(w, h) / 48; // 原版 lens 按 48dp 标定，按短边等比
    const surface = spec.surface || { color: [1, 1, 1, 0.14], alpha: 0.14 };
    out.push({
      type: "glass",
      key,
      rect: [x, y, w, h],
      radii: rad,
      z: 200,
      lens: { height: 12 * k, amount: 24 * k, depth: false, chroma: true },
      blur: 2 * k,
      colorMatrix: (window as any).GlassEngine?.vibrancy?.(),
      surface,
      alpha: spec.alpha,
      pad: Math.ceil((24 + 24 + 16) * k),
    });
  }
  return out;
}

const CONTROL_SELECTOR =
  "button.liquid-glass, button.liquid-tinted, button.liquid-tinted-soft, button.liquid-btn, .liquid-switch, .liquid-slider, .liquid-tabs";

/* 控件数量对不上就重装。现在每帧都会调一次（原来 20 帧一次 + 180ms 观察器，
 * 弹窗/选项切换时新控件要等半秒才有玻璃），所以这里必须便宜且不误判：
 *   · 用「已知原生节点集合」比对，而不是简单数个数 —— 隐藏面板（display:none）
 *     里的控件 install() 会跳过，数个数会永远对不上 → 每帧重装。
 *   · 只有「新出现且真的可量」的控件，或已装控件被移除 / 选项数变化才算脏。 */
/* 按钮材质签名：只在真正影响玻璃渲染的 class 变化时才重建。
 * 这些 class 都是 Vue 一切换就会改的（.liquid-on / .liquid-tinted /
 * .liquid-btn-danger），其余类名变化（hover、loading 之类）不触发重建。 */
/* 按钮材质：tint 的颜色 / alpha 与 surfaceColor。
 *
 * 这套材质每帧都会被 LiquidButton.draw 读一遍（this.opts.tint / surfaceColor），
 * 所以状态切换（.liquid-on 亮起、按钮在 tinted 与普通间切换）完全可以直接写回
 * comp.opts 原地换色 —— 不需要重建组件。重建会连带丢掉 InteractiveHighlight
 * 的按压弹簧与拖拽形变状态，表现就是「按下去拖走、松手不回弹，玻璃直接跳回
 * 原位」「切格式时按钮闪一下变成普通按钮」。 */
function buttonMaterial(
  n: HTMLElement,
  r: DOMRect,
  lane: "base" | "raised" | "panel",
  accent: number[],
  tinted: boolean,
  tintSoft: boolean,
  on: boolean,
  danger: boolean,
): { tint: number[] | null; surfaceColor: number[] | null } {
  /* 参考页 Tinted 按钮使用主题强调色 tint + surface alpha 0.75。
   * 之前按 短边/44 缩到 0.28~0.45，叠在深灰底上混成灰青（用户反馈「灰蒙蒙」）；
   * 这里对齐参考的 0.75 实心度，小按钮也保持饱和蓝。 */
  const dim = Math.min(r.width, r.height);
  const sizeFactor = Math.max(0.45, Math.min(1, dim / 44));
  const clearSurface = n.dataset.liquidClear !== undefined;
  let tintAlpha = 0;
  /* soft 档（.add-btn / UiButton.soft）只留一丝 accent 暗示。 */
  if (tintSoft) tintAlpha = 0.1;
  else if (tinted)
    tintAlpha =
      (danger ? 0.86 : 0.75) *
      (lane === "raised" || lane === "panel" ? 0.8 : 1);
  else if (on) tintAlpha = 0.26 * sizeFactor;
  const useTint = tinted || tintSoft || on;
  return {
    tint: useTint ? [accent[0], accent[1], accent[2], tintAlpha] : null,
    /* 普通玻璃表面：白色低透明度薄层，只负责把深底稍微托亮一点。
     * 0.14 叠在近黑顶栏上整排胶囊发灰泛白（用户反馈：左上菜单要恢复
     * 原来的深色玻璃底），按实测把白层压到 0.06 —— 深底上亮度回到
     * 原本的深炭灰（约 #272a30），图标/文字/Rim 不变。 */
    /* 普通玻璃表面：只要一点点冷白薄层托底，别再把深底糊成灰白。 */
    surfaceColor: useTint
      ? null
      : clearSurface
        ? null
        : n.dataset && n.dataset.liquidIcon
          ? [0.14, 0.14, 0.155, 0.62]
          : [1, 1, 1, 0.04],
  };
}

/* 材质签名：只留「必须重建」的项 —— 也就是构造时就固化的那些。
 * 圆角在 LiquidButton 构造里定死（radii 每帧按 opts.radius 算，其实也能热改，
 * 但按钮圆角不会中途变化，留着做兜底）；tint / surfaceColor 不再进签名，
 * 由 drawLoop 每帧热更新。 */
function buttonSig(n: HTMLElement): string {
  return String(parseFloat(getComputedStyle(n).borderTopLeftRadius) || 0);
}

/* 弹窗（.mask）与属性浮卡（.prop-card）里改走 CSS 玻璃的按钮不进 items —— 扫描
 * 候选时必须先剔掉，否则它们永远"未安装"，每次扫描都被判成脏并重装全部控件。
 * 开关（UiSwitch 根节点也是 <button class="liquid-switch">）、滑块、分段器仍走
 * WebGL 通道，不能按 tagName 一刀切。 */
const CSS_GLASS_BUTTONS =
  "button.liquid-glass, button.liquid-tinted, button.liquid-tinted-soft, button.liquid-btn";

function trackAsControl(el: HTMLElement): boolean {
  if (el.matches(CSS_GLASS_BUTTONS) && el.closest(".mask, .prop-card")) {
    if (
      el.closest(".prop-card") &&
      (el.classList.contains("liquid-btn-danger") ||
        el.classList.contains("liquid-card-circle"))
    ) {
      return true;
    }
    return !el.classList.contains("liquid-css-glass");
  }
  return true;
}

/* 距上次全量 DOM 扫描的渲染帧数。正常增删/类名变化由 MutationObserver 置
 * domStyleDirty 立即触发；这里只兜底「内联 style 改变导致原本 0 尺寸的控件
 * 重新出现」这类观察器 attributeFilter 看不到的情况。 */
let installScanCountdown = 0;

function ensureInstalled(): boolean {
  /* 控件数量对不上就重装。每帧都会调一次，必须便宜且不误判：
   *   · 全量 querySelectorAll / getComputedStyle / 未知控件的尺寸测量只在
   *     DOM 脏了或每 12 帧兜底扫描时做一次；
   *   · 其余帧只做 isConnected 与类名补回（防 Vue 复用节点时刷掉接管类名）。
   * 返回 true 表示控件表/画布通道发生了变化，本帧需要重新渲染。 */
  const checkStyle = domStyleDirty;
  const scanDom = checkStyle || ++installScanCountdown >= 12;
  if (scanDom) installScanCountdown = 0;
  let changed = false;
  const known = scanDom ? new Set<HTMLElement>() : null;
  let stale = false;
  for (const it of items) {
    if (!it.native.isConnected) {
      stale = true;
      break;
    }
    if (!scanDom) continue;
    known?.add(it.native);
    if (it.kind === "tabs") {
      const tabNatives = Array.from(
        it.native.querySelectorAll<HTMLElement>(".liquid-tab-native"),
      );
      if (!tabNatives.length || tabNatives.length !== it.comp.count) {
        stale = true;
        break;
      }
      it.tabNatives = tabNatives;
    }
    // getComputedStyle 是同步样式读取：只在扫描帧校验一次按钮圆角。
    else if (it.kind === "button" && buttonSig(it.native) !== it.sig) {
      stale = true;
      break;
    }
  }
  if (scanDom && !stale) {
    for (const r of document.querySelectorAll<HTMLElement>(CONTROL_SELECTOR)) {
      if (known?.has(r) || !trackAsControl(r)) continue;
      const b = r.getBoundingClientRect();
      if (b.width >= 4 && b.height >= 4) {
        stale = true;
        break;
      }
    }
  }
  if (checkStyle) domStyleDirty = false;
  if (stale) {
    install();
    changed = true;
  } else if (checkStyle) {
    /* DOM/主题变化后重算「祖先是否有不透明底色」，控件在浮卡/编辑器等遮挡区
     * 内外切换时自动在底层/顶层画布之间迁移，不重建组件与弹簧状态。 */
    const cache = new Map<HTMLElement, boolean>();
    for (const it of items) {
      if (it.lane === "raised" || it.lane === "panel") continue;
      const top = opaqueAncestors(it.native, cache);
      if (!!it.needsTop !== top) {
        it.needsTop = top;
        changed = true;
      }
    }
  }
  /* Vue 重渲染偶尔会把接管类名刷掉（尤其是切换 tab/格式后原生元素复用），
   * 每帧在这里补回去，否则原生控件会以原始样子和玻璃层叠在一起。 */
  for (const it of items) {
    if (!it.native.isConnected) continue;
    const need =
      it.kind === "button" ? "liquid-native-hidden" : "liquid-native-ghost";
    if (!it.native.classList.contains(need)) it.native.classList.add(need);
  }
  return changed;
}

/* 玻璃按钮的按下形变（scale 到 1 + 4dp/h）、跟随手指的位移，都写在
 * .lg-button 自己的 style.transform 上；而 BDG 的图标 / 文字是原生按钮里的
 * DOM 节点 —— 不同步的话，玻璃在放大、字却没动，看着就是「玻璃和内容脱层」。
 * 原版靠贴图把文字画进图层，这里把同一个 transform 抄给原生元素即可等价。 */
function syncDeform(): void {
  for (const it of items) {
    if (it.kind !== "button") continue;
    // GlisseMenu's close rebound owns the native trigger's transform until
    // its spring ends; never overwrite it with the engine pose.
    if (
      it.native.classList.contains("liquid-morph-owned") ||
      it.native.classList.contains("liquid-morph-rebound")
    )
      continue;
    const t = it.comp.el.style.transform;
    if (it.native.style.transform !== t) it.native.style.transform = t;
    const moveSel = it.native.dataset.liquidMove;
    if (moveSel) {
      const root = it.native.parentElement;
      if (root) {
        for (const el of root.querySelectorAll<HTMLElement>(moveSel)) {
          if (el.style.transform !== t) el.style.transform = t;
        }
      }
    }
  }
}

/** Mirror pointer hover from an interactive glass clone to its hidden native
 *  button (tooltip triggers) or to the delegated child segments. */
function attachHoverForward(source: HTMLElement, native: HTMLElement): void {
  const delegateSel = native.dataset.liquidDelegate;
  const simple = native.dataset.liquidHover !== undefined;
  if (!delegateSel && !simple) return;
  let hovered: HTMLElement | null = null;
  const init = (e: PointerEvent, bubbles: boolean): PointerEventInit => ({
    bubbles,
    cancelable: e.cancelable,
    pointerId: e.pointerId,
    pointerType: e.pointerType,
    isPrimary: e.isPrimary,
    clientX: e.clientX,
    clientY: e.clientY,
    screenX: e.screenX,
    screenY: e.screenY,
    // Mouse `pointermove` reports button=-1 when no button is pressed; Reka's
    // tooltip hover handlers expect 0 for a plain hover event.
    button: 0,
    buttons: 0,
    ctrlKey: e.ctrlKey,
    shiftKey: e.shiftKey,
    altKey: e.altKey,
    metaKey: e.metaKey,
  });
  const send = (
    target: HTMLElement,
    type: string,
    e: PointerEvent,
    bubbles: boolean,
  ) => target.dispatchEvent(new PointerEvent(type, init(e, bubbles)));
  const pick = (e: PointerEvent): HTMLElement | null => {
    if (!delegateSel) return native;
    const root = native.parentElement;
    return root
      ? pickDelegatedButton(
          root.querySelectorAll<HTMLElement>(delegateSel),
          e.clientX,
          e.clientY,
        )
      : null;
  };
  const leave = (e: PointerEvent, target: HTMLElement) => {
    send(target, "pointerout", e, true);
    send(target, "pointerleave", e, false);
  };
  const enter = (e: PointerEvent, target: HTMLElement) => {
    send(target, "pointerover", e, true);
    send(target, "pointerenter", e, false);
    send(target, "pointermove", e, true);
  };
  source.addEventListener(
    "pointermove",
    (e) => {
      const next = pick(e);
      if (next !== hovered) {
        if (hovered) leave(e, hovered);
        hovered = next;
        if (hovered) enter(e, hovered);
      } else if (hovered) {
        send(hovered, "pointermove", e, true);
      }
    },
    { passive: true },
  );
  const clear = (e: PointerEvent) => {
    if (!hovered) return;
    leave(e, hovered);
    hovered = null;
  };
  source.addEventListener("pointerleave", clear, { passive: true });
  source.addEventListener("pointercancel", clear, { passive: true });
}

/* 每帧把玻璃壳对齐到原生控件的当前布局框。
 *
 * 之前在 install() 里只算一次坐标 —— 窗口一缩放、侧栏一拖动、面板一折叠，
 * 原生控件全移动了，玻璃壳还钉在旧位置，于是整排按钮「跑歪」。
 *
 * 测量顺序有坑：按钮的形变（scale/translate）是我们自己抄到原生元素上的，
 * getBoundingClientRect 会把 transform 算进去。所以先把所有按钮的 transform
 * 清掉，再统一量（一次布局 flush），位置写完由 syncDeform() 重新贴上。 */
/* 元素被滚动容器裁掉时（整块不在可视区）：画布是独立的，不裁就会画到滚动
 * 区域外面。只看完全出界的情况（部分露出照常画）。
 * 祖先链与 overflow 样式很少变：按原生元素缓存滚动祖先列表，每帧只重新量
 * 各滚动容器的矩形（同一帧内还会被多个控件复用）。 */
const clipChainCache = new WeakMap<HTMLElement, HTMLElement[]>();
function clipAncestorsOf(native: HTMLElement): HTMLElement[] {
  let chain = clipChainCache.get(native);
  if (chain) return chain;
  chain = [];
  let cur = native.parentElement;
  while (cur && cur !== document.body && cur !== document.documentElement) {
    const cs = getComputedStyle(cur);
    const ov = cs.overflowX + " " + cs.overflowY;
    if (/(auto|scroll|hidden|clip)/.test(ov)) chain.push(cur);
    cur = cur.parentElement;
  }
  clipChainCache.set(native, chain);
  return chain;
}
function isClippedOut(
  native: HTMLElement,
  r: DOMRect,
  rectCache: Map<HTMLElement, DOMRect>,
): boolean {
  for (const cur of clipAncestorsOf(native)) {
    let cr = rectCache.get(cur);
    if (!cr) {
      cr = cur.getBoundingClientRect();
      rectCache.set(cur, cr);
    }
    if (
      r.bottom <= cr.top + 1 ||
      r.top >= cr.bottom - 1 ||
      r.right <= cr.left + 1 ||
      r.left >= cr.right - 1
    ) {
      return true;
    }
  }
  return false;
}

function layoutGlass(): boolean {
  if (items.length === 0) return false;
  let changed = false;
  const accentNow = accentRgb();
  for (const it of items) {
    if (
      it.native.classList.contains("liquid-morph-owned") ||
      it.native.classList.contains("liquid-morph-rebound")
    )
      continue;
    if (it.kind === "button" && it.native.style.transform)
      it.native.style.transform = "";
    if (it.kind === "button") {
      const moveSel = it.native.dataset.liquidMove;
      if (moveSel) {
        const root = it.native.parentElement;
        if (root) {
          for (const el of root.querySelectorAll<HTMLElement>(moveSel)) {
            if (el.style.transform) el.style.transform = "";
          }
        }
      }
    }
  }
  /* 宿主都是 fixed inset:0，视口坐标即宿主坐标；每个通道取一次即可。 */
  const hostRects = new Map<any, DOMRect>();
  const hostRectOf = (c: any): DOMRect => {
    if (!c?.host) return new DOMRect(0, 0, 0, 0);
    const cached = hostRects.get(c.host);
    if (cached) return cached;
    const hr = c.host.getBoundingClientRect();
    hostRects.set(c.host, hr);
    return hr;
  };
  /* 属性浮卡（.prop-card）是不透明卡片：它压住的地方不能再露出主界面控件的
   * 玻璃与图标，否则就是「导入音频按钮穿模到卡片上」。卡片位置会变（可拖拽），
   * 所以这里按当前矩形做重叠判定，而不是整体隐藏主界面玻璃。
   * 只对「卡片之外」的控件生效：卡片自己的 Toggle / BottomTabs 虽然也走 tabs
   * 通道，但它们就在卡片里，必须照常画。 */
  const cardEl = document.querySelector<HTMLElement>(".prop-card");
  const cardRect = cardEl ? cardEl.getBoundingClientRect() : null;
  const underCard = (native: HTMLElement, r: DOMRect): boolean => {
    if (!cardRect || cardRect.width <= 0) return false;
    if (cardEl && cardEl.contains(native)) return false;
    return (
      r.right > cardRect.left + 1 &&
      r.left < cardRect.right - 1 &&
      r.bottom > cardRect.top + 1 &&
      r.top < cardRect.bottom - 1
    );
  };

  const clipRectCache = new Map<HTMLElement, DOMRect>();
  for (const it of items) {
    try {
      const r = it.native.getBoundingClientRect();
      const el = it.comp?.el as HTMLElement | undefined;
      if (!el) continue;
      const lane = it.lane || "base";
      const c =
        lane === "panel"
          ? ctxSettings
          : lane === "raised"
            ? ctxRaised
            : lane === "tabs"
              ? ctxTabs
              : ctx;
      const hostRect = hostRectOf(c);
      /* 注意：不要再因为「有 .mask 弹窗打开」就隐藏非 raised 控件。
       * 画布 z(-1 / 25) 本来就在 .mask(60) 之下，会自然被遮罩盖住；之前
       * 一句 modalOpen 直接把主界面所有按钮的玻璃壳 display:none，而原生
       * 按钮的底色早已让位 → 打开设置时主界面按钮整片「消失」。
       * 弹窗内控件走 raised 通道（menu 画布 z 149），不受影响。 */
      let left = 0,
        top = 0,
        w = 0,
        h = 0;
      let hide =
        r.width < 1 ||
        r.height < 1 ||
        isClippedOut(it.native, r, clipRectCache) ||
        (it.kind === "button" &&
          it.native.classList.contains("liquid-morph-owned"));
      if (it.kind === "tabs") {
        hide =
          r.width < 8 ||
          r.height < 1 ||
          isClippedOut(it.native, r, clipRectCache);
        left = Math.round(r.left - hostRect.left);
        top = Math.round(r.top - hostRect.top);
        w = Math.round(r.width);
      } else if (it.kind === "button") {
        left = Math.round(r.left - hostRect.left);
        top = Math.round(r.top - hostRect.top);
        w = Math.round(r.width);
        h = Math.round(r.height);
      } else if (it.kind === "toggle") {
        // 玻璃 Toggle 固定 64×28，原生是 64×28（sm 尺寸下也居中兜住）
        left = Math.round(r.left - hostRect.left + (r.width - 64) / 2);
        top = Math.round(r.top - hostRect.top + (r.height - 28) / 2);
      } else {
        left = Math.round(r.left - hostRect.left);
        top = Math.round(r.top - hostRect.top + (r.height - 24) / 2);
        w = Math.round(r.width);
      }
      /* 普通通道里被属性浮卡盖住的控件不画（卡片不透明，画上去就是穿模）。
       * 卡片自己的控件（cardEl.contains）不受影响，照常画在卡片之上。
       * 只藏玻璃壳还不够：原生按钮的文字层被 body:has(.lg-canvas) 的规则抬到了
       * z-index:26（为了浮在顶层画布 z 25 之上），卡片只有 z 20 —— 文字会从卡
       * 片底下透出来（就是「导入音频」穿模到卡片上的那条）。所以连原生元素一起
       * 隐藏，卡片移开后再恢复。 */
      let hideByCard = false;
      if (lane !== "raised" && underCard(it.native, r)) {
        hide = true;
        hideByCard = true;
      }
      if (it.kind === "button") {
        const vis = hideByCard ? "hidden" : "";
        if (it.native.style.visibility !== vis) {
          it.native.style.visibility = vis;
          changed = true;
        }
      }
      /* 原生按钮被代码淡出（GlisseMenu 展开时把 trigger 的 opacity 写成 0，
       * 因为它要由 morph 出来的面板顶替）—— 玻璃壳必须同步消失，否则按钮
       * 已经"没了"、玻璃胶囊还停在原地，看着就是一个空壳。
       * 只认内联 opacity（GlisseMenu 写的正是内联值），不走 getComputedStyle，
       * 避免每帧为一整排按钮强制一次样式解析。 */
      if (it.kind === "button") {
        const rawOp = it.native.style.opacity;
        if (rawOp !== "" && parseFloat(rawOp) < 0.05) hide = true;
        /* 材质热更新：状态类（.liquid-on 亮起 / 导出格式切换导致按钮改材质）
         * 变了就地把 tint 写回组件，而不是重建组件。
         * 重建会连 InteractiveHighlight 的按压弹簧、拖拽位移一起丢掉 ——
         * 用户按住拖出形变、松手时本该欠阻尼回弹，重建后弹簧从零开始，
         * 玻璃直接瞬移回原位；切换格式时整排按钮也会闪一下变回普通外观。
         * 材质本身每帧都被 draw 读取，改 opts 立即生效。 */
        const tintedNow =
          it.native.classList.contains("liquid-tinted") ||
          it.native.classList.contains("liquid-btn-solid");
        const softNow = it.native.classList.contains("liquid-tinted-soft");
        const onNow = it.native.classList.contains("liquid-on");
        const dangerNow = it.native.classList.contains("liquid-btn-danger");
        const matKey =
          (tintedNow ? 1 : 0) |
          (softNow ? 2 : 0) |
          (onNow ? 4 : 0) |
          (dangerNow ? 8 : 0);
        if (matKey !== it.matKey || it.accentRef !== accentNow) {
          it.matKey = matKey;
          it.accentRef = accentNow;
          const m = buttonMaterial(
            it.native,
            r,
            lane === "raised" || lane === "panel" ? "raised" : "base",
            dangerNow ? dangerAccent() : accentNow,
            tintedNow,
            softNow,
            onNow,
            dangerNow,
          );
          it.comp.opts.tint = m.tint;
          it.comp.opts.surfaceColor = m.surfaceColor;
          changed = true;
        }
        /* 弹窗文字按钮：disabled 时把 WebGL 文字贴图的 tint 压灰（原生文字已藏）。 */
        if (it.labelColor) {
          const dis =
            it.native.hasAttribute("disabled") ||
            it.native.getAttribute("aria-disabled") === "true";
          const lc = dis
            ? [
                it.labelColor[0] * 0.5,
                it.labelColor[1] * 0.5,
                it.labelColor[2] * 0.5,
              ]
            : it.labelColor;
          const key = lc.join(",");
          if (it.labelColorKey !== key) {
            it.labelColorKey = key;
            it.comp.opts.textColor = lc;
            changed = true;
          }
        }
      } else if (it.kind === "tabs") {
        /* 分段选择器的选中态热更新：切换导出格式时，原生 aria-checked 变了，
         * 玻璃指示器要「弹」到新位置 —— 走 comp.setSelected（内部是
         * drag.animateToValue 欠阻尼弹簧），而不是重建组件。
         * 重建会把弹簧从 0 重新初始化，指示器直接瞬移到终点：就是用户说的
         * 「液态玻璃直接跳在那个按钮上，中间动画帧全丢了」。 */
        const optsNow = it.tabNatives ?? [];
        const selNow = optsNow.findIndex(
          (o) => o.getAttribute("aria-checked") === "true",
        );
        const aria = String(Math.max(0, selNow));
        if (aria !== it.lastAria) {
          it.lastAria = aria;
          changed = true;
          it.comp.setSelected(Math.max(0, selNow), performance.now());
        }
      }
      if (it.hidden !== hide) {
        it.hidden = hide;
        changed = true;
      }
      const disp = hide ? "none" : "";
      if (el.style.display !== disp) {
        el.style.display = disp;
        changed = true;
      }
      if (hide) {
        it.geo = undefined;
        // Keep the press spring converging while the morph owns the trigger;
        // otherwise its frozen animation flag would keep the frame loop alive.
        if (
          it.kind === "button" &&
          it.native.classList.contains("liquid-morph-owned") &&
          it.comp?.isAnimating
        ) {
          try {
            it.comp.buildRender?.();
          } catch {
            /* noop */
          }
        }
        continue;
      }
      const g = it.geo;
      if (g && g[0] === left && g[1] === top && g[2] === w && g[3] === h)
        continue;
      it.geo = [left, top, w, h];
      changed = true;
      el.style.left = left + "px";
      el.style.top = top + "px";
      if (it.kind === "toggle") continue;
      el.style.width = w + "px";
      if (it.kind === "button") {
        el.style.height = h + "px";
        // 形变量 4dp/h 依赖高度，高度变了要同步，否则按下缩放在新尺寸下不对
        if (it.comp.opts) it.comp.opts.height = h;
      } else if (it.kind === "slider") {
        if (it.comp.opts) it.comp.opts.width = w;
      }
    } catch {
      /* noop */
    }
  }
  return changed;
}

/* 顶层第二遍渲染必须用「干净」的元素表。
 *
 * 两个画布是**两个独立的 WebGL2 上下文**，纹理对象不能跨上下文使用。而组件
 * 产出的元素表里有两处天然是「上一个上下文的私有对象」：
 *   1) 按钮文字 layer 的 `texture` 键：`_renderLabel()` 把贴图上传到
 *      ctx.engine（底层）的 GL 上下文，键值在顶层上下文里根本不存在 —— 用它
 *      绘制等于绑一张不存在的纹理，实测整块按钮被画成纯白（用户看到的白方块）。
 *   2) 引擎合成 backdrop 后挂到元素上的 `_refrTex`：同样是底层上下文的纹理，
 *      顶层拿去折射会读到未定义内容。
 * 所以第二遍只拷一份浅副本，去掉这两样，并跳过文字 layer（BDG 的按钮文字/图标
 * 本来就由 DOM 画，glass 里那一层一直是空串）。 */
function cloneForTop(els: any[]): any[] {
  const out: any[] = [];
  for (const e of els) {
    if (!e) continue;
    /* 贴图纹理不跨上下文：只有已经同步上传到顶层引擎的贴图（BottomTabs 的
     * 标签层，见 components._setTexture）才能保留并参与叠加绘制；其余（如
     * 按钮文字层）直接跳过——顶层渲染里 layer 现在会按 z 序真正画到 out 上，
     * 绑一张不存在的纹理会画出白块。 */
    if (e.type === "layer" && e.texture) {
      if (
        !engineTop ||
        !engineTop.layerTextures ||
        !engineTop.layerTextures.has(e.texture)
      )
        continue;
    }
    const c = { ...e };
    delete c._refrTex;
    out.push(c);
  }
  return out;
}

/* 布局只在「可能变了」的时候重算：窗口缩放、尺寸观察器触发、或每 6 帧兜底
 * 一次。每帧都对 8 个元素做 clear-transform + getBoundingClientRect 会强制
 * 一次同步布局，在时间轴本来就重绘的情况下是白扔预算。 */
/* 菜单叠加画布上一帧是否画过东西。弹窗关闭 / 菜单收起后不再有 raised 元素，
 * 若不动画布，最后一帧玻璃（含标签白块/开关）会原样留在屏幕上（z 149 压在
 * 所有界面之上）。所以「从有到无」时清一次透明。 */
let menuDrawn = false;
function clearMenuCanvas(): void {
  const gl = engineMenu?.gl;
  if (!gl || !engineMenu) return;
  gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  gl.viewport(0, 0, engineMenu.w, engineMenu.h);
  gl.disable(gl.BLEND);
  gl.clearColor(0, 0, 0, 0);
  gl.clear(gl.COLOR_BUFFER_BIT);
}
let topDrawn = false;
function clearTopCanvas(): void {
  const gl = engineTop?.gl;
  if (!gl || !engineTop) return;
  gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  gl.viewport(0, 0, engineTop.w, engineTop.h);
  gl.disable(gl.BLEND);
  gl.clearColor(0, 0, 0, 0);
  gl.clear(gl.COLOR_BUFFER_BIT);
}

let rendering = false;
let syncQueued = false;

/* 立即跑一遍「安装检查 → 状态同步 → 布局 → 渲染」。
 * 除 rAF 帧循环外，滚动 / DOM 变更时还会在微任务里直接调用：滚动与 DOM 更新
 * 都发生在浏览器绘制之前，同步重算后画布与 DOM 在同一帧上屏，玻璃才真正贴住
 * 控件（原来布局每 6 帧才算一次，滚轮一滚玻璃就滞后、跑偏）。 */
function renderNow(skipIfUnchanged = false): void {
  if (!engine || disposed || rendering || document.hidden) return;
  rendering = true;
  try {
    ensureSettingsLayer();
    const installedChanged = ensureInstalled();
    const stateChanged = syncFromNative();
    const layoutChanged = layoutGlass();
    /* rAF 活跃窗口内的帧（任意 pointermove / scroll 触发）只有在控件表、状态或
     * 几何真的变化时才重画；时间轴拖拽等不涉及玻璃几何的交互不再驱动 WebGL。 */
    if (
      skipIfUnchanged &&
      !installedChanged &&
      !stateChanged &&
      !layoutChanged &&
      panelGlass.size === 0
    ) {
      syncDeform();
      return;
    }
    const els = collect("base");
    syncDeform();
    engine.render(els, {
      wallpaperSize: [window.innerWidth, window.innerHeight],
    });
    if (engineTop) {
      /* 顶层叠加画布只画被不透明区域（.editor / .prop-card 等）遮住底层的控件；
       * 其余控件只在底层画一次。没有顶层控件时清一次旧画面。 */
      if (hasTopLayerItems()) {
        engineTop.render(cloneForTop(collect("top")), {
          wallpaperSize: [window.innerWidth, window.innerHeight],
          overlay: true,
        });
        topDrawn = true;
      } else if (topDrawn) {
        topDrawn = false;
        clearTopCanvas();
      }
    }
    // 弹窗内控件（raised）：画在 menu 叠加画布上（z 149，压过 modal）。
    // Glisse 菜单的玻璃面板（panelGlass）也走这张画布，两者合并渲染。
    const raisedEls = collectRaised();
    if (engineMenu && (panelGlass.size || raisedEls.length)) {
      const mels = [...collectPanelGlass(), ...raisedEls];
      mels.forEach((e, i) => {
        e.__ord = i;
      });
      mels.sort((a, b) => (a.z || 0) - (b.z || 0) || a.__ord - b.__ord);
      engineMenu.render(mels, {
        wallpaperSize: [window.innerWidth, window.innerHeight],
        overlay: true,
      });
      menuDrawn = true;
    } else if (menuDrawn) {
      menuDrawn = false;
      clearMenuCanvas();
    }
    const panelEls = collectPanelLane();
    if (engineSettings && settingsCanvasEl && settingsPanelEl?.isConnected) {
      if (panelEls.length) {
        sizeSettingsEngine();
        if (settingsCanvasEl.style.display === "none")
          settingsCanvasEl.style.display = "";
        engineSettings.render(panelEls, {
          wallpaperSize: [settingsW, settingsH],
          overlay: true,
        });
      } else if (settingsCanvasEl.style.display !== "none") {
        settingsCanvasEl.style.display = "none";
      }
    }
    if (GLASS_DEBUG) {
      const w = window as any;
      w.__glassFrames = (w.__glassFrames || 0) + 1;
      w.__glassEls = els.length;
      w.__glassElKinds = els.map((e: any) => e.type).join(",");
    }
  } catch (e) {
    console.error("[glass] frame", e);
    if (GLASS_DEBUG)
      (window as any).__glassFrameErr = String((e as any)?.stack || e);
  } finally {
    rendering = false;
  }
}

/* 同一任务内的多次触发（连续的 scroll / mutation 回调）合并成一次微任务渲染。
 * activeMs <= 0 只渲染这一帧，不延长 rAF 活跃窗口（逐帧驱动方自行负责下一帧）。 */
function queueSync(activeMs = ACTIVE_AFTER_INPUT_MS): void {
  if (activeMs > 0) markActive(activeMs);
  if (syncQueued) return;
  syncQueued = true;
  queueMicrotask(() => {
    syncQueued = false;
    if (!disposed) renderNow();
  });
}

/* 组件里还有弹簧在收敛时必须继续出帧：只靠活动时间定时器可能在动画中途停帧。 */
function anyAnimating(): boolean {
  for (const it of items) {
    const a = it.comp?.isAnimating;
    if (typeof a === "function" ? a.call(it.comp) : a) return true;
  }
  return false;
}

function frame(): void {
  raf = 0;
  if (disposed || !engine || document.hidden) return;
  const animating = anyAnimating();
  // 没有输入、滚动、DOM 变化或动画时不再每帧重跑 DOM 测量 + 多引擎 WebGL；
  // 活跃窗口内也只对真实变化重画，避免时间轴拖拽等操作空转玻璃渲染。
  if (animating) {
    renderNow();
    scheduleFrame();
  } else if (performance.now() < activeUntil) {
    renderNow(true);
    scheduleFrame();
  }
}

/** Schedule a frame only while interaction / settle animation is active. */
function scheduleFrame(): void {
  if (disposed || raf || !engine || document.hidden) return;
  if (performance.now() >= activeUntil && !anyAnimating()) return;
  raf = requestAnimationFrame(frame);
}

/* --------------------------------------------------------------- 生命周期 */

function resize(): void {
  if (!engine) return;
  domStyleDirty = true;
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  engine.resize(window.innerWidth, window.innerHeight, dpr);
  engineTop?.resize(window.innerWidth, window.innerHeight, dpr);
  engineMenu?.resize(window.innerWidth, window.innerHeight, dpr);
}

/* 壁纸刷新统一走 generation 校验：每次刷新（或销毁）都会作废更早的异步合成，
 * 避免快速切换主题/背景时旧结果覆盖新结果。 */
const viewportWallpaper = createWallpaperRefresher({
  onApplied: () => queueSync(),
});
const settingsWallpaper = createWallpaperRefresher({
  onApplied: () => queueSync(),
});

/* 墙纸只跟视口尺寸有关：同一尺寸下多个引擎共用一份生成结果，
 * 避免 ResizeObserver 重复触发时为三个上下文反复编码/解码画布。 */
function refreshWallpaper(force = false): void {
  const w = window.innerWidth;
  const h = window.innerHeight;
  if (!force && w === wallpaperW && h === wallpaperH) return;
  wallpaperW = w;
  wallpaperH = h;
  // The settings panel has its own engine/size; refresh it independently so a
  // missing/undecodable background or `composed === wp` cannot skip it.
  applySettingsWallpaper();
  const targets = [engine, engineTop, engineMenu].filter(
    (eng): eng is GlassEngineInstance => !!eng,
  );
  void viewportWallpaper.refresh(
    targets,
    w,
    h,
    () => !disposed && w === wallpaperW && h === wallpaperH,
  );
}

/* Sync the panel-local engine with the current theme/background. Loads the
 * immediate theme fallback, then applies the async composite only if this
 * request is still the newest one and the engine/size are unchanged. */
function applySettingsWallpaper(): void {
  if (
    !engineSettings ||
    !settingsPanelEl?.isConnected ||
    settingsW <= 0 ||
    settingsH <= 0
  )
    return;
  const w = settingsW;
  const h = settingsH;
  const eng = engineSettings;
  void settingsWallpaper.refresh([eng], w, h, () => {
    return (
      !disposed &&
      engineSettings === eng &&
      settingsPanelEl?.isConnected === true &&
      settingsW === w &&
      settingsH === h
    );
  });
}

function disposeSettingsEngine(): void {
  settingsWallpaper.invalidate();
  try {
    engineSettings?.dispose?.();
  } catch {
    /* noop */
  }
  settingsCanvasEl?.remove();
  settingsHostEl?.remove();
  settingsPanelEl = null;
  settingsCanvasEl = null;
  settingsHostEl = null;
  settingsW = 0;
  settingsH = 0;
  settingsDpr = 0;
  ctxSettings = null;
  engineSettings = null;
}

/* 设置面板里单独建一套「面板本地」的画布/宿主：canvas 与 host 都挂进
 * .settings-panel，跟面板自身的 transform / opacity / overflow 一起移动与裁切。
 * 面板关闭时清掉引用；下次打开时重新创建。 */
function ensureSettingsLayer(): any {
  const panel = document.querySelector<HTMLElement>(".settings-panel");
  if (!panel) {
    if (settingsPanelEl || engineSettings) disposeSettingsEngine();
    return null;
  }
  if (settingsPanelEl !== panel) {
    if (settingsPanelEl || engineSettings) disposeSettingsEngine();
    settingsPanelEl = panel;
  }
  const GE = window.GlassEngine?.GlassEngine;
  if (!GE) return null;
  let canvas = settingsCanvasEl;
  let host = settingsHostEl;
  if (!canvas || !host) {
    canvas = document.createElement("canvas");
    canvas.className = "lg-canvas-settings";
    canvas.style.cssText =
      "position:absolute;inset:0;z-index:45;pointer-events:none;";
    host = document.createElement("div");
    host.className = "lg-host-settings";
    host.style.cssText =
      "position:absolute;inset:0;z-index:46;pointer-events:none;overflow:hidden;";
    settingsCanvasEl = canvas;
    settingsHostEl = host;
    engineSettings = null;
  }
  if (canvas.parentElement !== panel) panel.appendChild(canvas);
  if (host.parentElement !== panel) panel.appendChild(host);
  if (!engineSettings) {
    try {
      engineSettings = new GE(canvas, {
        alpha: true,
        premultipliedAlpha: true,
      });
    } catch (e) {
      console.error("[glass] settings engine failed", e);
      engineSettings = null;
      return null;
    }
    if (!ctxSettings) {
      ctxSettings = {
        host,
        engine: engineSettings,
        engineTop: null,
        dpr: 1,
        isLight: () => false,
        haptic: () => {},
        accent: accentRgb,
      };
    } else {
      ctxSettings.host = host;
      ctxSettings.engine = engineSettings;
    }
    settingsW = 0;
    settingsH = 0;
    settingsDpr = 0;
  }
  return ctxSettings;
}

function sizeSettingsEngine(): void {
  if (
    !engineSettings ||
    !settingsPanelEl ||
    !settingsPanelEl.isConnected ||
    !settingsCanvasEl
  )
    return;
  const w = Math.max(1, Math.round(settingsPanelEl.clientWidth));
  const h = Math.max(1, Math.round(settingsPanelEl.clientHeight));
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  if (w === settingsW && h === settingsH && dpr === settingsDpr) return;
  settingsW = w;
  settingsH = h;
  settingsDpr = dpr;
  engineSettings.resize(w, h, dpr);
  applySettingsWallpaper();
}

/* 早先用 clip-path 把顶层画布裁到每个控件的包围盒 —— 那会留下一条「玻璃之外、
 * 矩形之内」的近似底色环，用户看到的就是玻璃周围一圈黑框。现在顶层渲染本身
 * 就把形状外的 alpha 置 0（engine overlay 模式），裁剪不再需要。 */

function watchDom(): void {
  if (mo) mo.disconnect();
  mo = new MutationObserver(() => {
    /* 控件增删 / 弹窗切换 / 视图切换都发生在这里。不再延迟 180ms：立即重装
     * 缺失控件，并在本微任务之后同步渲染一次，避免切换瞬间前几帧还是旧界面。 */
    if (disposed) return;
    domStyleDirty = true;
    ensureInstalled();
    queueSync();
  });
  mo.observe(document.body, {
    childList: true,
    subtree: true,
    attributes: true,
    attributeFilter: ["class", "aria-checked", "role"],
  });
}

async function boot(): Promise<void> {
  await loadGlassRuntime([shadersUrl, engineUrl, physicsUrl, componentsUrl]);

  const GE = window.GlassEngine;
  C = window.Components ?? null;
  const P = window.Physics;
  if (!GE || !C || !P) {
    console.error("[glass] 原版引擎未挂载到 window");
    markGlassFailed();
    return;
  }

  const canvas = canvasEl.value;
  const host = hostEl.value;
  if (!canvas || !host) return;

  try {
    engine = new GE.GlassEngine(canvas);
    // 顶层画布要能「只露出玻璃」：必须带 alpha，且按预乘 alpha 合成
    if (canvasTopEl.value) {
      engineTop = new GE.GlassEngine(canvasTopEl.value, {
        alpha: true,
        premultipliedAlpha: true,
      });
    }
    // 菜单玻璃画布同样是叠加模式（形状外透明，只露玻璃）
    if (canvasMenuEl.value) {
      engineMenu = new GE.GlassEngine(canvasMenuEl.value, {
        alpha: true,
        premultipliedAlpha: true,
      });
    }
  } catch (e) {
    console.error("[glass] WebGL2 不可用", e);
    markGlassFailed();
    return;
  }
  document.documentElement.classList.remove("bdg-glass-failed");

  const laneCtx = (host: HTMLElement, eng: any, top: any) => ({
    host,
    engine: eng,
    engineTop: top || null,
    dpr: 1, // 原版 app.js 同样是 1：组件内部按 CSS px 画贴图
    isLight: () => false, // BDG 是深色应用，走原版暗色分支
    haptic: () => {},
    accent: accentRgb,
  });
  ctx = laneCtx(host, engine, engineTop);
  if (hostTabsEl.value) ctxTabs = laneCtx(hostTabsEl.value, engine, engineTop);
  if (hostRaisedEl.value && engineMenu)
    ctxRaised = laneCtx(hostRaisedEl.value, engineMenu, null);

  resize();
  /* WebGL 上下文丢失后重建三个主引擎；很多显卡在驱动重置 / 睡眠唤醒后会
   * 丢上下文，不重建的话原生控件已被隐藏，界面只剩空白。 */
  const rebuildGlass = () => {
    engine = new GE.GlassEngine(canvas);
    engineTop = canvasTopEl.value
      ? new GE.GlassEngine(canvasTopEl.value, {
          alpha: true,
          premultipliedAlpha: true,
        })
      : null;
    engineMenu = canvasMenuEl.value
      ? new GE.GlassEngine(canvasMenuEl.value, {
          alpha: true,
          premultipliedAlpha: true,
        })
      : null;
    if (settingsCanvasEl && settingsPanelEl?.isConnected) {
      engineSettings = new GE.GlassEngine(settingsCanvasEl, {
        alpha: true,
        premultipliedAlpha: true,
      });
      if (ctxSettings) ctxSettings.engine = engineSettings;
    }
    if (ctx) {
      ctx.engine = engine;
      ctx.engineTop = engineTop;
    }
    if (ctxTabs) {
      ctxTabs.engine = engine;
      ctxTabs.engineTop = engineTop;
    }
    if (ctxRaised) ctxRaised.engine = engineMenu!;
    for (const it of items) {
      const c = it.comp;
      if (!c) continue;
      if ("_texSig" in c) c._texSig = "";
      if ("_texSigBig" in c) c._texSigBig = "";
    }
    resize();
    refreshWallpaper(true);
    if (engineSettings) {
      settingsW = 0;
      settingsH = 0;
      settingsDpr = 0;
      sizeSettingsEngine();
    }
    const glass = (window as any).__glass;
    if (glass) {
      glass.engine = engine;
      glass.engineTop = engineTop;
    }
    queueSync();
  };
  const onContextLost = (e: Event) => {
    e.preventDefault();
    (window as any).__glassContextLost =
      ((window as any).__glassContextLost || 0) + 1;
  };
  const onContextRestored = () => {
    try {
      rebuildGlass();
      (window as any).__glassContextRestored =
        ((window as any).__glassContextRestored || 0) + 1;
    } catch (err) {
      console.error("[glass] restore failed", err);
    }
  };
  for (const cv of [canvas, canvasTopEl.value, canvasMenuEl.value]) {
    if (!cv) continue;
    cv.addEventListener("webglcontextlost", onContextLost, false);
    cv.addEventListener("webglcontextrestored", onContextRestored, false);
    globalCleanup.push(() => {
      cv.removeEventListener("webglcontextlost", onContextLost, false);
      cv.removeEventListener("webglcontextrestored", onContextRestored, false);
    });
  }
  refreshWallpaper(true);

  ro = new ResizeObserver(() => {
    resize();
    refreshWallpaper();
    queueSync();
  });
  ro.observe(document.documentElement);

  const onWinResize = () => {
    queueSync();
  };
  window.addEventListener("resize", onWinResize);
  globalCleanup.push(() => window.removeEventListener("resize", onWinResize));

  const onVisibility = () => {
    if (!document.hidden) queueSync();
  };
  document.addEventListener("visibilitychange", onVisibility);
  globalCleanup.push(() =>
    document.removeEventListener("visibilitychange", onVisibility),
  );

  /* Theme / background / appearance settings changed: regenerate wallpaper and
   * let the next frame repaint the glass surfaces with the new accent. Coalesce
   * rapid live color-picker updates into one rebuild per ~60ms. */
  const onAppearance = () => {
    if (appearanceTimer) return;
    appearanceTimer = window.setTimeout(() => {
      appearanceTimer = 0;
      if (disposed) return;
      invalidateChrome();
      domStyleDirty = true;
      refreshWallpaper(true);
      queueSync();
    }, 60);
  };
  window.addEventListener("bdg-appearance-changed", onAppearance);
  globalCleanup.push(() => {
    window.removeEventListener("bdg-appearance-changed", onAppearance);
    if (appearanceTimer) {
      window.clearTimeout(appearanceTimer);
      appearanceTimer = 0;
    }
  });

  /* 任何滚动容器（属性浮卡、设置抽屉、导出弹窗、列表…）滚动时，玻璃壳在固定
   * 画布上的位置必须立刻跟着原生控件走。scroll 不冒泡，所以用捕获阶段监听
   * window，一次性覆盖所有滚动容器；回调里立刻同步重算布局并重渲染。 */
  const onAnyScroll = () => queueSync();
  window.addEventListener("scroll", onAnyScroll, true);
  globalCleanup.push(() =>
    window.removeEventListener("scroll", onAnyScroll, true),
  );

  markActive(3000);

  trackGlobalPointer();
  watchDom();

  // 先立刻试一次（多数情况下 DOM 已就绪），装不上由帧循环兜底
  install();

  if (GLASS_DEBUG)
    (window as any).__glass = {
      engine,
      engineTop,
      ctx,
      install,
      count: () => items.length,
      why: () => (window as any).__glassWhy,
      dbg: () =>
        items.map((it) => ({
          kind: it.kind,
          lastAria: it.lastAria,
          value: it.comp?.drag ? it.comp.drag.value : null,
          target: it.comp?.drag ? it.comp.drag.targetValue : null,
          scaleX: it.comp?.drag ? it.comp.drag.scaleX : null,
        })),
      pointerDowns: () => pointerDowns,
      /* 诊断用：弹窗 raised 通道的最终元素表 + 菜单引擎（层纹理表在引擎里）。 */
      raised: () => collectRaised(),
      menu: () => engineMenu,
      /* 诊断用：raised 组件自己的标签贴图 canvas（看它到底画了什么）。 */
      raisedTex: () =>
        items
          .filter((it) => it.lane === "raised" && (it.comp as any)?._texCanvas)
          .map((it) => ({
            cls: it.native.className.toString().slice(0, 40),
            normal: {
              w: (it.comp as any)._texCanvas.width,
              h: (it.comp as any)._texCanvas.height,
              url: (it.comp as any)._texCanvas.toDataURL(),
            },
            big: {
              w: (it.comp as any)._texCanvasBig.width,
              h: (it.comp as any)._texCanvasBig.height,
              url: (it.comp as any)._texCanvasBig.toDataURL(),
            },
          })),
      /* 浮层玻璃注入（Glisse 菜单用）：每帧覆盖 spec，alpha<=0 自动跳过。 */
      pushPanel: (key: string, spec: any) => panelGlass.set(key, spec),
      removePanel: (key: string) => panelGlass.delete(key),
      gestures: () =>
        items.map((it) => ({
          kind: it.kind,
          isDown: it.kind === "button" ? !!it.comp?._isDown : undefined,
          off:
            it.kind === "button"
              ? it.comp?.highlight?.offset?.map((v: number) => +v.toFixed(1))
              : undefined,
          press: it.comp?.drag
            ? +it.comp.drag.pressProgress.toFixed(3)
            : it.kind === "button"
              ? +(it.comp?.highlight?.pressProgress ?? 0).toFixed(3)
              : undefined,
          tf: it.comp?.el ? it.comp.el.style.transform : "",
        })),
      // 诊断用：手动推进若干帧（headless 下 rAF 不会持续触发）
      tick: (n = 1) => {
        for (let i = 0; i < n; i++) renderNow();
        return (window as any).__glassEls;
      },
      /* 诊断用：把整块画布内容导出成 dataURL。
       * headless 的合成器抓不到 WebGL 画布，只能自己 readPixels 再翻转 y 还原。 */
      dump: () => {
        if (!engine) return "";
        const gl = engine.gl;
        const w = engine.w;
        const h = engine.h;
        syncFromNative();
        engine.render(collect(), {
          wallpaperSize: [window.innerWidth, window.innerHeight],
        });
        const buf = new Uint8Array(w * h * 4);
        gl.bindFramebuffer(gl.FRAMEBUFFER, null);
        gl.readPixels(0, 0, w, h, gl.RGBA, gl.UNSIGNED_BYTE, buf);
        const c = document.createElement("canvas");
        c.width = w;
        c.height = h;
        const g2 = c.getContext("2d");
        if (!g2) return "";
        const img = g2.createImageData(w, h);
        const row = w * 4;
        for (let y = 0; y < h; y++) {
          img.data.set(buf.subarray((h - 1 - y) * row, (h - y) * row), y * row);
        }
        g2.putImageData(img, 0, 0);
        return c.toDataURL("image/png");
      },
      probe: (x: number, y: number) => {
        if (!engine) return [0, 0, 0, 0];
        const gl = engine.gl;
        const dpr = engine.dpr || 1;
        const px = new Uint8Array(4);
        gl.bindFramebuffer(gl.FRAMEBUFFER, null);
        gl.readPixels(
          Math.round(x * dpr),
          Math.round((window.innerHeight - y) * dpr),
          1,
          1,
          gl.RGBA,
          gl.UNSIGNED_BYTE,
          px,
        );
        return [px[0], px[1], px[2], px[3]];
      },
    };
}

onMounted(() => {
  document.documentElement.classList.add("bdg-glass-layer");
  void boot().catch((err) => {
    console.error("[glass] boot failed", err);
    markGlassFailed();
  });
});

onBeforeUnmount(() => {
  disposed = true;
  document.documentElement.classList.remove("bdg-glass-layer");
  cancelAnimationFrame(raf);
  raf = 0;
  window.clearTimeout(installTimer);
  ro?.disconnect();
  mo?.disconnect();
  globalCleanup.forEach((f) => f());
  clearItems();
  invalidateChrome();
  panelGlass.clear();
  disposeSettingsEngine();
  try {
    engine?.dispose?.();
    engineTop?.dispose?.();
    engineMenu?.dispose?.();
  } catch {
    /* noop */
  }
  engine = null;
  engineTop = null;
  engineMenu = null;
  ctx = null;
  ctxTabs = null;
  ctxRaised = null;
  C = null;
  if (GLASS_DEBUG) (window as any).__glass = undefined;
});
</script>

<template>
  <canvas ref="canvasEl" class="lg-canvas" />
  <canvas ref="canvasTopEl" class="lg-canvas lg-canvas-top" />
  <canvas ref="canvasMenuEl" class="lg-canvas lg-canvas-menu" />
  <div ref="hostEl" class="lg-host" />
  <div ref="hostTabsEl" class="lg-host lg-host-tabs" />
  <div ref="hostRaisedEl" class="lg-host lg-host-raised" />
</template>

<style>
/* 面板底色交给画布绘制（原版 .card{background:transparent} 同一个道理）。
   不透明 DOM 背景会盖在玻璃之上，折射直接失效。 */
.lg-canvas ~ * .app-bg,
html.bdg-glass-layer body .app-bg {
  display: none !important;
}
html.bdg-glass-layer body {
  background: transparent !important;
}
html.bdg-glass-layer body header.topbar,
html.bdg-glass-layer body .projectbar,
html.bdg-glass-layer body .sidebar,
html.bdg-glass-layer body .transport {
  background-color: transparent !important;
}

/* 顶层画布：压在面板 / 编辑器之上，只露出玻璃本身（叠加模式，形状外透明）。
 * 玻璃压上去之后，被接管的原生按钮要把自己的图标 / 文字抬到它上面 —— 玻璃
 * 是「底」，内容才是「面」。 */
/* 顶层画布 z 25：压过属性卡片（--bdg-z-card = 20）与菜单（30 以下由 DOM 盖住），
 * 仍在面板(40)/modal(60)之下。弹窗里的控件改走 menu 叠加画布（z 149）。 */
html.bdg-glass-layer body .lg-canvas.lg-canvas-top {
  z-index: 25;
}
/* 菜单玻璃画布：压在应用面板之上、菜单内容（z-index 150）之下。
 * 玻璃是「底」，菜单项是「面」，与原版 glass canvas + DOM 内容的层级一致。 */
html.bdg-glass-layer body .lg-canvas.lg-canvas-menu {
  z-index: 149;
}
/* 原生按钮里的文字 / 图标由 DOM 绘制，必须浮在顶层玻璃画布（z 25）之上，
 * 否则会被玻璃整块盖住 —— 表现就是「所有按钮只剩玻璃、图标文字全没了」。
 * 26 仍低于弹层菜单（150）与 modal（60）。 */
html.bdg-glass-layer body button.liquid-native-hidden:not(.liquid-passive) {
  position: relative;
  z-index: 26;
  /* The interactive LiquidButton clone lives in .lg-host and must receive the
     pointer for press/drag effects; scoped component rules such as
     .editor-hint-action { pointer-events: auto } must not re-enable hits on
     the visually hidden native button. Passive buttons (help, analysis, …)
     have no interactive clone and must keep their native pointer events. */
  pointer-events: none !important;
}
/* 弹窗（.mask）里的控件走 menu 叠加画布（z 149），文字层必须比它更高。
 * 不给这条，导出弹窗的「取消 / 导出」就成了两块没有文字的玻璃片 ——
 * 玻璃画在 149 上、文字还在 26，整块被盖住。 */
html.bdg-glass-layer body .mask button.liquid-native-hidden {
  position: relative;
  z-index: 150;
}
</style>
