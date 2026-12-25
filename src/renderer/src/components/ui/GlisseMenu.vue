<script setup lang="ts">
/**
 * GlisseMenu —— 1:1 移植 Glisse 1.0.2 Menu 组件的「图标形变→面板」动画。
 *
 * 原版机制（不是卡片 scale 弹出）：
 *  - 点击后触发按钮淡出，按钮里的图标克隆成一个 40×40 glyph 飞出；
 *  - 玻璃 surface 从按钮尺寸 (o) 用二阶弹簧插值「长成」面板尺寸 (s)，
 *    全过程带挤压 / 过冲 / rotate 摆动，圆角从胶囊过渡到 20px；
 *  - 菜单内容用 clip-path: inset(... round ...) 从图标范围裁切展开 + blur 退散；
 *  - 弹簧内核 / 常量 / 逐帧公式逐字对齐源码（见 liquid-glass/menu-morph.js）。
 *
 * 功能层沿用 reka-ui：DropdownMenuRoot/Trigger/Content 提供定位、键盘导航、
 * 菜单项高亮与 select 事件；BDG 的 UiDropdownItem 等一行不改。
 */
import { ref, watch, provide, onBeforeUnmount } from "vue";
import {
  DropdownMenuContent,
  DropdownMenuRoot,
  DropdownMenuTrigger,
} from "reka-ui";
import { DROPDOWN_SELECT } from "./dropdown-context";
import {
  spring,
  morphFrame,
  overflowsAbove,
} from "../../liquid-glass/menu-morph";

const props = withDefaults(defineProps<{ align?: "start" | "end" }>(), {
  align: "start",
});
const emit = defineEmits<{ select: [value: string] }>();
const open = defineModel<boolean>("open", { default: false });

provide(DROPDOWN_SELECT, (v: string) => emit("select", v));

const rootEl = ref<HTMLElement | null>(null);
const cardEl = ref<HTMLElement | null>(null);
const surfaceEl = ref<HTMLElement | null>(null);
const glyphEl = ref<HTMLElement | null>(null);
const ghostEl = ref<HTMLElement | null>(null);
const contentEl = ref<HTMLElement | null>(null);

let anim: ReturnType<typeof spring> | null = null;
let closing = false;
/** 收起时的上一帧位置，用来压掉弹簧冲过 0 之后那下「弹回去」的回弹 */
let lastPaintL = Infinity;
const glyphIcon = ref("");

/* ---------- 收尾「撞击回弹」 ----------
 * 面板缩回按钮、两者逐像素重合的那一帧：立刻换成真按钮，然后在这颗真按钮上做
 * 「被推一把」——沿收起方向退一点点、左上角陷进屏幕里、轻微失焦，再弹回原样。
 *
 * 顺序很关键。之前是「让面板停在原地把回弹演完，再撤掉面板换按钮」：那 300ms 里
 * 位移只有 1~2px（每帧 0.1px），肉眼就是动画结束后顿住不动，然后突然换成按钮。
 * 现在改成先换按钮、再在按钮上弹，收尾就是「落地 → 被撞一下 → 归位」一条线。 */
let hitAnim: ReturnType<typeof spring> | null = null;
let hitTimer = 0;
let hitEl: HTMLElement | null = null;
let hitActive = false;
let hitEnginePose:
  | ((
      pose: {
        tx: number;
        ty: number;
        rot: number;
        sx: number;
        sy: number;
      } | null,
    ) => void)
  | null = null;
/** 一次收起只弹一次（applyFrame 在 l≈0 时会被连续多帧调用） */
let hitPlayed = false;
/** 面板已撤下（收起彻底结束）：此后 morph 弹簧若还有余帧，一律不许再写 DOM ——
 *  否则它会把刚恢复的真按钮 opacity 又写回 0（首版就踩了这个坑：收完按钮消失了）。 */
let parked = false;
/** 收起方向 = 展开方向的反向；收起时按钮朝它被「撞」出去 */
let closeDir = { x: -1, y: -1 };

// 撞击回弹的曲线：它发生在「面板已经变成按钮」之后，所以必须短、必须看得见。
// 之前的 65/12.5 峰值在 135ms、要 500ms 才收干净，1~2px 的位移摊在这么长的尾巴上
// 每帧只走 0.1px —— 明明在动，看起来却像停住了。现在 180/26（ζ≈0.97 临界）：
// 峰值 ~75ms、位移 2.4px、300ms 内收干净，是一下干脆的「被推」。
const HIT_STIFF = 180; // ωn≈13.4
const HIT_DAMP = 26; // ζ≈0.97：出去就回来，不来回弹跳
const HIT_PEAK = 2.4; // 峰值位移 px（k 的归一化基准）
// v 的语义 = 「沿收起方向的位移量」：从 0 涨到峰值再回 0。
const HIT_VEL = 86; // 与上面的频率配平后峰值 ≈2.4px @ ~75ms
const HIT_STOP = 0.12; // 位移衰减到这个量级就收尾，剩下的交给 CSS 过渡
const HIT_MS = 900; // 兜底时长
// 「被推一把」的立体量：左上角陷进去、左边翘起、轻微失焦。都以 k(0→1) 按比例缩放。
// 面内倾斜幅度（deg）。屏幕坐标 y 向下：正角=顺时针=左端上翘，
// 乘 closeDir.x（start 侧=-1）后得负值 → 必须再取负才是「左边高」。
const HIT_TILT = -1.5;
const HIT_TILT_X = 5.5; // 上边后退（deg）：rotateX 正角 = 顶边沿 z 轴远离 → 上半变窄
// 左边后退（deg）。rotateY 正角在屏幕坐标里是「右端后退」，而收起方向朝左
// （closeDir.x=-1），要后退的是左端 → 乘 closeDir.x（不是 -closeDir.x）。
// 之前写成 -closeDir.x，透视把右半截压小，看着就像「右边缩了、左边没缩」。
const HIT_TILT_Y = 4.5;
const HIT_BLUR = 0.45; // 失焦模糊（px）
// 被压扁的量（比例）：参照 .menu-btn:active 的 scale(0.94) —— 位移只有 1~2px 时，
// 光靠平移在 60fps 下每帧 0.1px，肉眼等于没动；缩放是「尺寸」变化，3px+ 的
// 边缘位移一眼就能看见，这也是这个按钮自己按下去的手感。
const HIT_SQUASH = 0.055;

/** 推压的 transform（按钮唯一载体，面板在交接时已撤下） */
function pushTransform(v: number) {
  const k = Math.min(1, Math.abs(v) / HIT_PEAK);
  return (
    `perspective(240px) ` +
    `translate(${(closeDir.x * v).toFixed(2)}px, ${(closeDir.y * v).toFixed(2)}px) ` +
    `rotate(${(HIT_TILT * closeDir.x * k).toFixed(2)}deg) ` +
    `rotateX(${(HIT_TILT_X * -closeDir.y * k).toFixed(2)}deg) ` +
    `rotateY(${(HIT_TILT_Y * closeDir.x * k).toFixed(2)}deg) ` +
    `scale(${(1 - HIT_SQUASH * k).toFixed(4)})`
  );
}

function stopHit() {
  if (hitTimer) clearTimeout(hitTimer);
  hitTimer = 0;
  hitAnim?.stop();
  hitAnim = null;
  hitActive = false;
  if (hitEnginePose) {
    hitEnginePose(null);
    hitEnginePose = null;
  }
  if (hitEl) {
    // 还原 CSS 那套 420ms 弹簧：从当前位置平滑接回去，不会硬切
    hitEl.style.transition = "";
    hitEl.style.transform = "";
    hitEl.style.filter = "";
    // Rebound finished: release the native transform so the WebGL layer can
    // resume normal pose tracking.
    hitEl.classList.remove("liquid-morph-rebound");
    hitEl = null;
  }
}

/**
 * 面板 → 真按钮的交接。调用时面板已缩到与按钮逐像素重合（同一尺寸/圆角/材质/内容），
 * 所以「撤面板 + 显按钮」发生在同一帧里，切换本身看不出来；紧接着的撞击回弹落在
 * 真按钮上，不再是「面板停在原地做 1px 位移」。
 */
function handOff(button: HTMLElement, card: HTMLElement) {
  parked = true; // morph 弹簧的余帧不许再写 DOM
  card.style.display = "none";
  button.style.removeProperty("opacity");
  impactRebound(button);
}

function impactRebound(button: HTMLElement) {
  stopHit();
  if (matchMedia("(prefers-reduced-motion: reduce)").matches) {
    button.classList.remove("liquid-morph-owned");
    return;
  }
  // The surface has landed on the trigger: show the WebGL glass again right
  // now (never a CSS fallback that swaps material after the rebound).
  button.classList.remove("liquid-morph-owned");
  const enginePose = (
    button as unknown as {
      __bdgLiquidMorphPose?: (
        pose: {
          tx: number;
          ty: number;
          rot: number;
          sx: number;
          sy: number;
        } | null,
      ) => void;
    }
  ).__bdgLiquidMorphPose;
  hitEl = button;
  hitActive = true;
  // CSS 的 transition 会跟内联值抢帧：整个回弹期间交给弹簧逐帧写
  button.style.transition = "none";
  if (typeof enginePose === "function") {
    /* WebGL glass button: drive the 2D push (translate + z-rotate + squash)
     * through the engine pose. Glass and native icon stay pixel-locked. */
    hitEnginePose = enginePose;
    hitAnim = spring(0, HIT_STIFF, HIT_DAMP, (v) => {
      if (!hitEl) return;
      if (Math.abs(v) < HIT_STOP) {
        stopHit();
        return;
      }
      const k = Math.min(1, Math.abs(v) / HIT_PEAK);
      enginePose({
        tx: closeDir.x * v,
        ty: closeDir.y * v,
        rot: (HIT_TILT * closeDir.x * k * Math.PI) / 180,
        sx: 1 - HIT_SQUASH * k,
        sy: 1 - HIT_SQUASH * k,
      });
    });
  } else {
    /* CSS/fallback trigger: original native 3D push + blur rebound. */
    button.classList.add("liquid-morph-rebound");
    hitAnim = spring(0, HIT_STIFF, HIT_DAMP, (v) => {
      if (!hitEl) return;
      // 衰减到几乎看不见时收尾：从渐变末端交回 CSS，避免硬切出「顿一下」
      if (Math.abs(v) < HIT_STOP) {
        stopHit();
        return;
      }
      const k = Math.min(1, Math.abs(v) / HIT_PEAK);
      hitEl.style.transform = pushTransform(v);
      // 陷进去的那一下带一点失焦：倍率很小（峰值 0.45px），只是「虚了一丁点」
      hitEl.style.filter = `blur(${(HIT_BLUR * k).toFixed(2)}px)`;
    });
  }
  hitAnim.set(0, false, HIT_VEL);
  hitTimer = window.setTimeout(stopHit, HIT_MS);
}

/** reka 的 ref 可能是组件实例，统一取到真实 DOM */
function dom(refVal: any): HTMLElement | null {
  if (!refVal) return null;
  if (refVal instanceof HTMLElement) return refVal;
  return refVal.$el ?? refVal.value ?? null;
}

function getButton(): HTMLElement | null {
  return rootEl.value?.querySelector("button") ?? null;
}

/** 抓按钮里的 lucide svg，克隆成 glyph（源码里 glyph 就是 trigger icon 的副本） */
function syncGlyphIcon() {
  const btn = getButton();
  const svg = btn?.querySelector("svg");
  glyphIcon.value = svg ? svg.outerHTML : "";
}

/**
 * 把按钮的「内容」整份克隆到 ghost 层。
 * 收起最后一段，形变体本身就是按钮：图标 + 文字都得在，否则会先出现一个空胶囊，
 * 文字再从原位置慢慢渗出来（两套动画叠化）。
 * 图标用 visibility:hidden 保留占位 —— 图标本身由 glyph 负责（它要从面板里飞回原位）。
 */
function syncGhost(button: HTMLElement) {
  const ghost = dom(ghostEl.value);
  if (!ghost) return;
  const cs = getComputedStyle(button);
  ghost.innerHTML = `<span class="lg-menu-ghost-inner">${button.innerHTML}</span>`;
  const inner = ghost.firstElementChild as HTMLElement;
  if (!inner) return;
  inner.style.width = `${button.offsetWidth}px`;
  inner.style.height = `${button.offsetHeight}px`;
  for (const p of [
    "fontFamily",
    "fontSize",
    "fontWeight",
    "letterSpacing",
    "color",
    "gap",
    "padding",
    "lineHeight",
  ] as const) {
    inner.style[p] = cs[p];
  }
}

let measureRaf = 0;
function startOpen() {
  cancelAnimationFrame(measureRaf);
  stopHit();
  measureRaf = requestAnimationFrame(() => {
    const button = getButton();
    const card = dom(cardEl.value);
    const surface = dom(surfaceEl.value);
    const glyph = dom(glyphEl.value);
    const ghost = dom(ghostEl.value);
    const content = dom(contentEl.value);
    if (!button || !card || !surface || !glyph || !ghost || !content) return;

    // The WebGL glass layer owns the idle trigger; yield the trigger to
    // GlisseMenu's original morph/re-bound animation and clear any residual
    // engine transform before measuring.
    button.classList.remove("liquid-morph-rebound");
    button.classList.add("liquid-morph-owned");
    button.style.removeProperty("transform");
    button.style.removeProperty("filter");
    button.style.removeProperty("transition");

    syncGlyphIcon();
    syncGhost(button);

    const o = { width: button.offsetWidth, height: button.offsetHeight };
    // 面板尺寸必须先脱离 morph 变换测量：临时清空内联 transform
    card.style.display = "block";
    const s = { width: card.offsetWidth, height: card.offsetHeight };
    const d = parseFloat(getComputedStyle(card).borderTopLeftRadius) || 0;
    const alignEnd = props.align === "end";
    const sideTop = overflowsAbove(button, s.height);
    const rotateSign = (alignEnd ? 1 : -1) * (sideTop ? -1 : 1);
    const maxDrop = Math.min(
      1.85 * o.height,
      0.3 * Math.max(0, s.height - o.height),
    );

    card.dataset.held = alignEnd ? "end" : "start";
    card.dataset.side = sideTop ? "top" : "bottom";

    // 收起方向 = 展开方向的反向（align=start + side=bottom → 面板在右下 → 收回朝左上）
    closeDir = { x: alignEnd ? 1 : -1, y: sideTop ? 1 : -1 };
    hitPlayed = false;

    // reka 在 host 外面又套了一层 popper 壳（position:fixed + transform +
    // will-change:transform）。它既是 stacking context 又是 backdrop root，会让
    // 里面所有 backdrop-filter 采到空。给它打标记，CSS 里降级成 display:contents。
    // （reka 每次定位会重写 style，所以只能用 class + !important，不能写 inline。）
    const popper = card.parentElement?.parentElement as HTMLElement | null;
    if (popper && popper !== rootEl.value)
      popper.classList.add("lg-menu-popper");

    // 锚点：card 用 position:fixed 直接落到按钮角（held=start 贴左上、held=end 贴
    // 右上；side=top 贴底边）。不用 transform 定位有两个原因：
    //  1) 祖先一旦有 transform，子元素的 backdrop-filter 只能采到空的 backdrop
    //     root（之前面板「不透 + 没模糊」就是这么来的）；
    //  2) fixed 不受祖先 overflow 裁切，面板能正常盖到内容区上。
    // 原版 card 是相对按钮容器 absolute 定位，这里换成视口坐标的等价写法。
    const br = button.getBoundingClientRect();
    card.style.position = "fixed";
    card.style.top = `${sideTop ? br.bottom - s.height : br.top}px`;
    card.style.left = `${alignEnd ? br.right - s.width : br.left}px`;
    card.style.right = "auto";
    card.style.bottom = "auto";

    // glyph 初始尺寸 = 按钮尺寸（源码 r.style.width/height = o）
    glyph.style.width = `${o.width}px`;
    glyph.style.height = `${o.height}px`;
    // 克隆图标按真实图标的像素尺寸画（原版写死 16px 是因为它自己就是 16px 图标；
    // BDG 这里是 lucide size-3.5，量出来 15px，差 1px 在尾帧会显成一圈毛边）。
    const iconEl = button.querySelector("svg");
    const ir = iconEl?.getBoundingClientRect();
    if (ir?.width) glyph.style.setProperty("--lg-glyph-size", `${ir.width}px`);

    const ctx = {
      o,
      s,
      d,
      alignEnd,
      sideTop,
      rotateSign,
      maxDrop,
      ahead: false,
      closing: false,
      // 克隆图标的落点修正：图标中心 - 按钮中心（图标不在按钮正中时非 0）
      glyphOrigin: {
        dx: ir ? ir.x + ir.width / 2 - (br.x + o.width / 2) : 0,
        dy: ir ? ir.y + ir.height / 2 - (br.y + o.height / 2) : 0,
      },
    };
    const els = {
      card,
      surface,
      glyph,
      ghost,
      ghostInner: ghost.firstElementChild as HTMLElement | null,
      content,
      button,
    };

    // 必须先复位 closing：applyFrame 收到 l=0 时若 closing 还是上一次收起留下的
    // true，会被「收起走到头」的分支当场隐藏，表现为「关掉再立刻打开时面板不出现」。
    closing = false;
    lastPaintL = Infinity;
    parked = false; // 重新打开：允许写 DOM

    // display:block 到弹簧第一帧之间若不做任何事，会露出一次「满尺寸面板」——
    // 就是开头那下跳。这里先同步把 l=0 的帧写上去（surface 缩回按钮尺寸、内容被
    // clip 掉、整体透明），同一个任务内浏览器只会绘制最终状态。
    applyFrame(morphFrame(0, ctx), els);

    anim?.stop();
    anim = spring(0, 600, 46, (a) => {
      // 收起阶段只允许单向收缩：弹簧是欠阻尼的，冲过 0 后 Ji() 会把 l 夹在 0，
      // surface 尺寸就会按 l=0 重算而突然「弹回」按钮大小再消失 —— 收尾那下跳。
      // 这里只夹视觉值，弹簧本身的曲线/时长不动。
      if (closing) {
        if (a > lastPaintL) a = lastPaintL;
        lastPaintL = a;
      }
      // closing 传给公式：收起方向不许把面板压得比按钮还小（见 menu-morph.js）
      ctx.closing = closing;
      applyFrame(morphFrame(a, ctx), els);
    });
    anim.set(1);
  });
}

function applyFrame(
  f: ReturnType<typeof morphFrame>,
  els: {
    card: HTMLElement;
    surface: HTMLElement;
    glyph: HTMLElement;
    ghost: HTMLElement;
    ghostInner: HTMLElement | null;
    content: HTMLElement;
    button: HTMLElement;
  },
) {
  // 面板已经撤下：morph 弹簧的余帧不许再写 DOM（详见 parked 的注释）
  if (parked) return;
  const { card, surface, glyph, ghost, ghostInner, content, button } = els;
  if (f.morphing) card.setAttribute("data-morphing", "");
  else card.removeAttribute("data-morphing");

  const sf = f.surface;
  surface.style.width = sf.width;
  surface.style.height = sf.height;
  // 推压阶段由 impactRebound 接管（此刻 l=0，morph 的基准变换本来就是恒等）
  if (!hitActive) surface.style.transform = sf.transform;
  surface.style.borderRadius = sf.borderRadius;
  surface.style.opacity = sf.opacity;
  // 末段「面板→按钮」的材质渐变进度，CSS 里按它插值底色 / 模糊 / 投影
  surface.style.setProperty("--lg-btnify", String(f.btnify));
  if (sf.landed) surface.style.setProperty("--lg-landed", sf.landed);
  else surface.style.removeProperty("--lg-landed");

  // 收起全程真按钮保持不可见：这一段「面板 + ghost」本身就是按钮（尺寸/圆角/材质/
  // 内容都缩到与按钮一致），真按钮若按 l<0.08 提前淡入，会在面板还偏小（被挤压到
  // 75×34 以下、还差几像素归位）时先露出它更大的外框 —— 看上去就是「收回来后有两层」。
  // 换回真按钮的唯一时机是面板撤掉那一帧（handOff），此时两者重合。
  button.style.opacity = closing ? "0" : f.button.opacity;

  glyph.style.opacity = f.glyph.opacity;
  if (!hitActive) {
    glyph.style.transform = f.glyph.transform;
    glyph.style.filter = f.glyph.filter;
  }

  // 按钮内容镜像：与 surface 同尺寸同变换，内部按按钮宽高比缩放并垂直居中
  ghost.style.opacity = f.ghost.opacity;
  ghost.style.width = f.ghost.width;
  ghost.style.height = f.ghost.height;
  if (!hitActive) ghost.style.transform = f.ghost.transform;
  if (ghostInner) {
    ghostInner.style.transform = f.ghost.innerScale
      ? `scale(${f.ghost.innerScale})`
      : "";
    ghostInner.style.top = f.ghost.innerTop;
  }

  content.style.opacity = f.content.opacity;
  content.style.transform = f.content.transform;
  content.style.filter = f.content.filter;
  content.style.clipPath = f.content.clipPath;

  // 面板缩到按钮尺寸的这一刻：立刻交接给真按钮，并在真按钮上开始撞击回弹。
  // 面板此刻与按钮完全重合（尺寸/圆角/材质/内容一致），切换本身看不出来；
  // 回弹必须落在按钮上 —— 留在面板上做的话，那 300ms 里位移只有 1px，看着像卡住。
  if (closing && f.l <= 0.001 && !hitPlayed) {
    hitPlayed = true;
    handOff(button, card);
  }
}

function startClose() {
  if (!anim) {
    const c = dom(cardEl.value);
    if (c) c.style.display = "none";
    parked = true;
    const button = getButton();
    button?.style.removeProperty("opacity");
    button?.classList.remove("liquid-morph-owned", "liquid-morph-rebound");
    return;
  }
  closing = true;
  // 源码收起：tune(121, 15.4) 后 set(0)
  anim.tune(121, 15.4);
  anim.set(0);
}

watch(open, (v) => (v ? startOpen() : startClose()));
onBeforeUnmount(() => {
  cancelAnimationFrame(measureRaf);
  anim?.stop();
  stopHit();
  getButton()?.classList.remove("liquid-morph-owned", "liquid-morph-rebound");
});
</script>

<template>
  <div ref="rootEl" class="lg-menu">
    <DropdownMenuRoot v-model:open="open">
      <DropdownMenuTrigger as-child
        ><slot name="trigger"
      /></DropdownMenuTrigger>
      <!-- Content 仅作为 reka 的透明定位/功能壳；真正的 morph card 是它的子元素 -->
      <DropdownMenuContent
        class="lg-menu-host"
        :align="align"
        :side-offset="0"
        :avoid-collisions="false"
        force-mount
      >
        <div
          ref="cardEl"
          class="lg-menu-card"
          :data-phase="open ? 'open' : 'leaving'"
        >
          <span
            ref="surfaceEl"
            class="lg-menu-surface lg-glass"
            aria-hidden="true"
          ></span>
          <!-- 按钮内容镜像：面板缩回按钮的最后一段由它接管，避免出现「空胶囊」 -->
          <span ref="ghostEl" class="lg-menu-ghost" aria-hidden="true"></span>
          <span
            ref="glyphEl"
            class="lg-menu-glyph"
            aria-hidden="true"
            v-html="glyphIcon"
          ></span>
          <div ref="contentEl" class="lg-menu-content" role="none">
            <slot />
          </div>
        </div>
      </DropdownMenuContent>
    </DropdownMenuRoot>
  </div>
</template>

<style>
/* ======== 原版 lg-menu CSS（1:1，颜色变量映射到 BDG 主题） ========
 * 坐标基准：card 相对 .lg-menu（按钮容器）absolute 定位，top:0 + right:0
 * （held=end）或 left:0（held=start），即 card 的 (0,0) 贴住按钮角。
 * morph 公式的位移全部基于这个基准，所以定位规则必须与源码逐字一致。 */
.lg-menu {
  display: inline-flex;
  position: relative;
}
/* reka 的 Content 只做功能壳（focus / 键盘 / select / 点外部关闭）。
   display:contents 让它不产生定位盒，card 的 offsetParent 回到 .lg-menu，
   与原版「card 直接挂在按钮容器下」的坐标基准一致。 */
.lg-menu-host {
  display: contents !important;
}
/* reka 的 popper 定位壳：它默认是 position:fixed + transform + will-change:transform，
   既建立了 stacking context，又成了子元素的 backdrop root —— 里面任何元素的
   backdrop-filter 都只能采到空，玻璃就变成死板色块。这里把它彻底降级成
   display:contents（无盒、无 transform），定位交给 card 自己做 fixed。 */
.lg-menu-popper {
  display: contents !important;
  transform: none !important;
  will-change: auto !important;
}
.lg-menu-card {
  display: none;
  box-sizing: border-box;
  width: 200px;
  color: var(--bdg-text);
  transform-origin: calc(100% - 20px) 20px;
  touch-action: none;
  -webkit-user-select: none;
  user-select: none;
  border-radius: 20px;
  font-size: 14px;
  position: absolute;
  top: 0;
  right: 0;
  z-index: var(--bdg-z-popover, 150);
  outline: none;
}
.lg-menu-card[data-phase="leaving"] {
  pointer-events: none;
}
/* 原版：held=start → 贴按钮左上角；side=top → 贴按钮底边（向上展开） */
.lg-menu-card[data-held="start"] {
  transform-origin: 20px 20px;
  left: 0;
  right: auto;
}
.lg-menu-card[data-side="top"] {
  top: auto;
  bottom: 0;
}
.lg-menu-surface.lg-glass {
  /* 真·毛玻璃：CSS backdrop-filter 采样「背后的真实应用内容」再模糊 + 提饱和，
   * 所以面板是通透的磨砂玻璃，而不是引擎贴图糊出来的实心色块。
   * 底色 = BDG 面板色 + 0.55 alpha（原版暗色 lg-glass ≈ 0.62），边缘高光与投影
   * 仍用 CSS 补。注意：祖先不能有 transform / opacity / filter，否则 backdrop
   * 会被框住采不到内容（.lg-menu-popper 已被降级成 display:contents）。 */
  border-radius: inherit;
  width: 100%;
  height: 100%;
  /* --lg-btnify 是「面板→按钮」的材质进度（0=玻璃面板，1=按钮）：
   * 收起最后一段直接把这个元素渐变成按钮的材质，而不是让面板淡出、按钮淡入。
   * 两层叠加：底层是面板色（随进度退到 0），上层是按钮的 -neutral 底色（随进度涌上来）。 */
  background:
    linear-gradient(
        rgb(var(--bdg-neutral) / calc(0.16 * var(--lg-btnify, 0))),
        rgb(var(--bdg-neutral) / calc(0.16 * var(--lg-btnify, 0)))
      )
      border-box,
    rgb(
      var(--bdg-panel-rgb, 22 22 23) / calc(0.55 * (1 - var(--lg-btnify, 0)))
    );
  -webkit-backdrop-filter: blur(calc(20px - 8px * var(--lg-btnify, 0)))
    saturate(calc(1.7 - 0.3 * var(--lg-btnify, 0)));
  backdrop-filter: blur(calc(20px - 8px * var(--lg-btnify, 0)))
    saturate(calc(1.7 - 0.3 * var(--lg-btnify, 0)));
  box-shadow:
    inset 0 0 0 0.75px
      rgb(255 255 255 / calc(0.14 - 0.065 * var(--lg-btnify, 0))),
    inset 0 1px 0 rgb(255 255 255 / calc(0.07 + 0.11 * var(--lg-btnify, 0))),
    inset 1px 0 0 rgb(255 255 255 / calc(0.11 * var(--lg-btnify, 0))),
    inset 0 -1px 0 rgb(255 255 255 / calc(0.1 * var(--lg-btnify, 0))),
    inset -1px 0 0 rgb(255 255 255 / calc(0.085 * var(--lg-btnify, 0))),
    0 12px 40px rgb(0 0 0 / calc(0.45 * (1 - var(--lg-btnify, 0))));
  pointer-events: none;
  position: absolute;
  top: 0;
  right: 0;
}
/* 按钮内容镜像：盒子尺寸/变换与 surface 完全一致（宽高每帧从 morph 结果写进来），
   内容在里面按按钮宽高比缩放并垂直居中，所以面板还没缩到按钮大小时也不会浮在顶部。
   图标用 visibility 占位但仍然隐藏 —— 图标本身由 glyph 负责飞回原位。 */
.lg-menu-ghost {
  pointer-events: none;
  position: absolute;
  top: 0;
  right: 0;
  transform-origin: 50% 50%;
  z-index: 2;
  color: var(--bdg-text);
}
.lg-menu-ghost-inner {
  position: absolute;
  left: 0;
  display: inline-flex;
  align-items: center;
  box-sizing: border-box;
  white-space: nowrap;
  transform-origin: 0 0;
}
.lg-menu-ghost-inner > svg {
  width: var(--lg-glyph-size, 15px);
  height: var(--lg-glyph-size, 15px);
  visibility: hidden;
}
.lg-menu-card[data-held="start"] .lg-menu-ghost {
  left: 0;
  right: auto;
}
.lg-menu-card[data-held="start"] .lg-menu-surface.lg-glass {
  left: 0;
  right: auto;
}
.lg-menu-card[data-morphing] .lg-menu-surface.lg-glass {
  --lg-drop-edge: calc(1 - var(--lg-landed, 0));
}
.lg-menu-glyph {
  pointer-events: none;
  place-items: center;
  display: grid;
  grid-template-columns: 1fr;
  position: absolute;
  top: 0;
  right: 0;
  color: var(--bdg-accent, #0a84ff);
  /* 与 ghost 一致：围绕盒子中心旋转/缩放，收尾时图标才不会比文字多偏几个像素 */
  transform-origin: 50% 50%;
}
.lg-menu-card[data-held="start"] .lg-menu-glyph {
  left: 0;
  right: auto;
}
.lg-menu-glyph > svg {
  width: var(--lg-glyph-size, 16px);
  height: var(--lg-glyph-size, 16px);
}
.lg-menu-content {
  flex-direction: column;
  padding: 6px;
  display: flex;
  position: relative;
  transform-origin: 0 0;
  will-change: transform, opacity, clip-path, filter;
}
.lg-menu-card [role="menuitem"] {
  border-radius: 14px;
  min-height: 32px;
}
.lg-menu-card [role="separator"] {
  margin: 6px 8px;
}
</style>
