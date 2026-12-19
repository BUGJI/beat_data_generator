/**
 * Glisse Menu 的「图标形变 → 面板」动画内核。
 * 1:1 移植自 Glisse 1.0.2 离线双击版 index.html 内联 JS 的 Menu 组件（ea）：
 *   - 弹簧 D：标准二阶阻尼弹簧（stiffness/damping），rAF 统一驱动
 *   - 三个过冲查找表 Yi / Xi / J，以及 clamp/Ji、分段插值 Qi
 *   - 逐帧 morph 公式：surface 从按钮尺寸长成面板、glyph 飞出、content 用
 *     clip-path inset(round) 裁切展开、圆角从胶囊过渡到 20px。
 * 源码里 sugar-minified 的变量名一律保留语义注释，公式逐字不改。
 */

/* ---------- 弹簧（源码 w / T / D） ---------- */
const springs = new Set();
let rafId = 0;
let lastTime = -Infinity;
let _now = 0;

function stepSpring(s, dt) {
  const n = s.value - s.target;
  const r = s.velocity;
  const i = s.damping / 2;
  const a = i * i - s.stiffness;
  if (Math.abs(a) < 1e-4) {
    const ex = Math.exp(-i * dt);
    const o = r + i * n;
    s.value = s.target + ex * (n + o * dt);
    s.velocity = ex * (r - i * o * dt);
  } else if (a > 0) {
    const o = Math.sqrt(a);
    const s1 = -i + o;
    const c = -i - o;
    const l = (r - c * n) / (s1 - c);
    const u = n - l;
    s.value = s.target + l * Math.exp(s1 * dt) + u * Math.exp(c * dt);
    s.velocity = l * s1 * Math.exp(s1 * dt) + u * c * Math.exp(c * dt);
  } else {
    const o = Math.sqrt(-a);
    const ex = Math.exp(-i * dt);
    const c = Math.cos(o * dt);
    const l = Math.sin(o * dt);
    s.value = s.target + ex * (n * c + ((r + i * n) / o) * l);
    s.velocity = ex * (r * c - ((i * r + s.stiffness * n) / o) * l);
  }
}

function loop(t) {
  rafId = 0;
  _now = Date.now();
  // dt 夹在 [1/240, 1/30] 秒：
  //  - 上界防掉帧：偶发一帧卡顿（比如重绘/合成抖动）时按 33ms 积分，
  //    不会一步跳过去一大截，开合首尾就不会出现「窜一下」；
  //  - 下界防 0 帧：首帧 rAF 时间戳可能和调度时间几乎相同，dt≈0 会让这一帧
  //    白跑（画一次旧值），下一帧再猛跨一步，看起来就是卡一下。
  const raw = (t - lastTime) / 1000;
  const dt = Number.isFinite(raw)
    ? Math.min(1 / 30, Math.max(1 / 240, raw))
    : 1 / 60;
  lastTime = t;
  for (const s of springs) {
    // 子步积分：stiffness=600 的弹簧是按 ~8ms 一帧调的，一帧直接积 33ms 会
    // 一步跨掉 0.5 以上（开场那下「噌」地跳出来就是这么来的）。把一帧切成
    // ≤8ms 的小步累积，低帧率下曲线仍然是正确轨迹，只是采样点变少。
    let remain = dt;
    while (remain > 1e-6) {
      const h = Math.min(1 / 125, remain);
      stepSpring(s, h);
      remain -= h;
    }
    if (Math.abs(s.value - s.target) < 1e-4 && Math.abs(s.velocity) < 0.001) {
      s.value = s.target;
      s.velocity = 0;
      springs.delete(s);
    }
    s.paint(s.value);
  }
  if (springs.size) rafId = requestAnimationFrame(loop);
}

function reducedMotion() {
  return (
    typeof matchMedia === "function" &&
    matchMedia("(prefers-reduced-motion: reduce)").matches
  );
}

/** D(value, stiffness, damping, paint) —— 与源码同签名 */
export function spring(value, stiffness, damping, paint) {
  const s = {
    value,
    target: value,
    velocity: 0,
    stiffness,
    damping,
    paint,
  };
  return {
    paint: () => paint(s.value),
    set(target, immediate = false, vel) {
      s.target = target;
      if (vel !== undefined) s.velocity = vel;
      if (immediate || document.hidden || reducedMotion()) {
        s.value = target;
        s.velocity = 0;
        springs.delete(s);
        paint(target);
      } else {
        springs.add(s);
        _now = Date.now();
        if (!rafId) {
          // 以「调度时刻」为时间基准，等 rAF 真正到来时 dt 就是真实的一帧时长；
          // 之前这里是在 rAF 回调里把 lastTime 覆盖成 t，于是首帧 dt=0。
          lastTime = performance.now();
          rafId = requestAnimationFrame(loop);
        }
      }
    },
    tune(stiffness_, damping_) {
      s.stiffness = stiffness_;
      s.damping = damping_;
    },
    stop: () => springs.delete(s),
  };
}

/* ---------- 常量与查找表（源码 Ki/qi/Ji/Yi/Xi/J/Zi/Qi） ---------- */
export const Ki = 20;
export const qi = 16;
export const Ji = (e) => Math.min(1, Math.max(0, e));
export const Yi = [
  0, 0.02, 0.07, 0.13, 0.21, 0.3, 0.38, 0.47, 0.56, 0.65, 0.73, 0.82, 0.89,
  0.95, 0.99, 1, 0.98, 0.92, 0.78, 0.5, 0,
];
export const Xi = [
  0, 0.07, 0.24, 0.46, 0.69, 0.88, 1, 0.98, 0.89, 0.8, 0.72, 0.64, 0.57, 0.52,
  0.42, 0.31, 0.21, 0.1, 0, 0, 0,
];
export const J = [
  0, 0.4, 0.8, 4.5, 9.5, 11.1, 10.1, 8.4, 6.8, 4.9, 2.9, 1.9, 1.1, 0.2, 0, 0, 0,
  0, 0, 0, 0,
];
export const Zi = Math.max(...J);
export const Qi = (e, t) => {
  const n = Math.min(e.length - 2, Math.floor(t * (e.length - 1)));
  return e[n] + (e[n + 1] - e[n]) * (t * (e.length - 1) - n);
};

/**
 * 上方是否空间不足（源码 ta）。用于决定菜单向上/向下弹。
 */
export function overflowsAbove(anchor, menuHeight) {
  // 原版 ta(e,t)：a=上方可用空间，o=下方可用空间；仅当上方<8px 且下方更大时才向上弹
  const rect = anchor.getBoundingClientRect();
  let bottom = 0;
  let top = window.innerHeight;
  for (let el = anchor.parentElement; el; el = el.parentElement) {
    const cs = getComputedStyle(el);
    if (!cs.overflowY || cs.overflowY === "visible") continue;
    const r = el.getBoundingClientRect();
    bottom = Math.max(bottom, r.top);
    top = Math.min(top, r.bottom);
  }
  const above = top - rect.top - menuHeight;
  const below = rect.bottom - menuHeight - bottom;
  return above < 8 && below > above;
}

/**
 * 逐帧 morph 求值（源码 D(0,600,46, a=>{...}) 的回调）。
 * 返回一组要写到 DOM 的样式，调用方直接赋值，公式逐字对齐源码。
 */
export function morphFrame(a, ctx) {
  const { o, s, d, alignEnd, sideTop, rotateSign, maxDrop, ahead } = ctx;
  // glyph（克隆图标）的落点 = 按钮里「真实图标」的中心，不是按钮盒子的中心。
  // 原版 trigger 是纯图标按钮，图标就居中，两者重合；BDG 的按钮是 [图标 + 文字]，
  // 图标中心比按钮中心偏左 ~18px。不补这个偏移，收起最后几帧克隆图标会停在按钮
  // 正中间、正好压在「文件」两个字上 —— 就是那个一闪而过的残影图标。
  const gx = ctx.glyphOrigin ? ctx.glyphOrigin.dx : 0;
  const gy = ctx.glyphOrigin ? ctx.glyphOrigin.dy : 0;
  const l = Ji(a);
  const u = l === 1;
  const f = l < 0.4 ? Math.sin((Math.PI * l) / 0.4) ** 2 : 0;
  const p = Ji((l - 0.27) / 0.73) ** 1.45;

  // surface 宽 / 高：从按钮尺寸插值到面板尺寸，带挤压与过冲
  let m = o.width * (1 - 0.32 * f) + (s.width - o.width) * p;
  const h = maxDrop * Qi(Yi, l);
  // 原版 trigger 是方形图标按钮（o.width ≈ o.height），所以「surface 最小高度」直接
  // 拿按宽度插值出来的 m 当代值。BDG 的菜单按钮是 75×34 的横向胶囊，宽高比差 2.2 倍：
  // 直接沿用会让收起末尾几帧长成 ~75×75 的方块（radius = min(m,v)/2 → 变成圆），
  // 然后 display:none 瞬间消失 —— 收尾那下「卡跳」就是它。
  // 按按钮自身宽高比把下限折回真实高度；方形按钮下 aspect=1，与原式逐字等价。
  const aspect = o.width ? o.height / o.width : 1;
  const tmpH = Math.min(
    m * aspect * (1 + 0.45 * Ji(l / 0.18) * Ji((0.9 - l) / 0.4)),
    s.height - h,
  );
  let v = Math.max(o.height * (1 - 0.2 * f) + (s.height - o.height) * p, tmpH);
  if (ctx.closing) {
    // 收起方向不允许「比按钮还小」：原版的挤压把宽度压到 o.width*0.68，收尾时会看到
    // 胶囊先缩成窄条再长回按钮宽度 —— 那段来回的形变非常显眼，也打断了「一直往里收」
    // 的连贯感。这里只把下限钳在按钮自身尺寸上，形状只会从大往小单调收敛。
    m = Math.max(m, o.width);
    v = Math.max(v, o.height);
  }

  // 位移：glyph 起始位置 + 面板下移
  const y = alignEnd
    ? s.width - m - 0.41 * o.width * Qi(Xi, l)
    : 0.41 * o.width * Qi(Xi, l);
  const T = sideTop ? s.height - h - v : h;
  const E = rotateSign * Qi(J, l); // 旋转摆动，峰值 ~11°

  // 圆角：从「胶囊的最小半径」过渡到面板圆角，最后 9% 完成
  const D = Math.min(m, v) / 2;
  const O = D + (d - D) * Ji((l - 0.9) / 0.09) ** 2;
  const k = Qi(J, l) / Zi;
  const A = O + ((sideTop ? 0.38 : 0.62) * v - O) * k;
  const j = O + ((sideTop ? 0.62 : 0.38) * v - O) * k;
  const M = (e) => `${O / e}px / ${A / e}px ${A / e}px ${j / e}px ${j / e}px`;

  const N = y + m / 2;
  const P = T + v / 2;
  const F = s.width ? Math.min(1, (1.3 * m) / s.width) : 1;
  const I = y + (m - s.width * F) / 2;
  const L = sideTop ? T + v - s.height * F : T;
  const R = Math.max(0, s.height - v / F);

  // 「把面板变成按钮」的进度：l 从 0.3 收到 0.08 之间 0 → 1。
  // 面板缩到按钮尺寸的最后一段，直接过渡成按钮的材质（底色/模糊/阴影），
  // 这样就不是「面板淡出 + 按钮淡入」两套动画叠化，而是一个物体在换材质。
  const btnify = Ji((0.3 - l) / 0.22);
  // 按钮内容的镜像（图标 + 文字）：贴着 surface 一起缩小，l=0 时与真按钮逐像素重合。
  // 原版 trigger 是纯图标按钮（glyph 落回就够了），BDG 按钮还带文字，缺了它收尾会
  // 先出现一个「空胶囊」，文字再单独渗出来。
  // 尺寸/变换与 surface 完全一致（同一套 width/height/transform），内容在内部按按钮
  // 宽高比缩放并垂直居中 —— 面板还没完全缩到按钮大小时，内容也不会浮在顶部。
  const ghostScale = m / o.width;
  const ghostTop = (v - o.height * ghostScale) / 2;

  return {
    u,
    l,
    btnify,
    morphing: !u && l !== 0,
    surface: {
      width: u ? "" : `${m}px`,
      height: u ? "" : `${v}px`,
      transform: u
        ? ""
        : `translate(${y - (alignEnd ? s.width - m : 0)}px, ${T}px) rotate(${E}deg)`,
      borderRadius: u ? "" : M(1),
      landed: u ? "" : String(Ji((l - 0.9) / 0.09) ** 2),
      // 收起末段不再淡出到 0：它要一直亮着变成按钮（否则中间会出现空胶囊）。
      opacity: String(Math.max(Ji(l / 0.25), btnify)),
    },
    ghost: {
      // l > 0.42 完全让位给菜单内容，l < 0.24 完全接管（此时面板已是按钮大小）
      opacity: u ? "0" : String(Ji((0.42 - l) / 0.18)),
      width: u ? "" : `${m}px`,
      height: u ? "" : `${v}px`,
      transform: u
        ? ""
        : `translate(${y - (alignEnd ? s.width - m : 0)}px, ${T}px) rotate(${E}deg)`,
      innerScale: u ? "" : String(ghostScale),
      innerTop: u ? "" : `${ghostTop}px`,
    },
    button: {
      opacity: l === 0 || ahead ? "" : String(1 - Ji(l / 0.08)),
    },
    glyph: {
      opacity: String(1 - Ji((l - 0.06) / 0.16)),
      // 落点必须和 ghost（按钮内容镜像）在同一坐标系：图标中心 = 按钮里的图标中心 × 缩放比。
      // 原式用「面板中心 - 按钮半宽」定位，缩放时偏移量不跟着缩，收尾会比文字掉队 16px+。
      // 平移/旋转/缩放都以元素中心为锚（CSS transform-origin: 50% 50%），
      // 这样旋转轴和 ghost 一致，收尾时不会比文字多偏几个像素。
      transform: `translate(${
        y -
        (alignEnd ? s.width - o.width : 0) +
        (o.width / 2 + gx) * ghostScale -
        o.width / 2
      }px, ${
        T + ghostTop + (o.height / 2 + gy) * ghostScale - o.height / 2
      }px) rotate(${E}deg) scale(${ghostScale})`,
      filter: l === 0 ? "" : `blur(${5 * Ji(l / 0.2)}px)`,
    },
    content: {
      opacity: String(Ji((l - 0.3) / 0.4)),
      transform: u
        ? ""
        : `translate(${N}px, ${P}px) rotate(${E}deg) translate(${I - N}px, ${
            L - P
          }px) scale(${F})`,
      filter: u || l < 0.3 ? "" : `blur(${6 * (1 - p)}px)`,
      clipPath: u
        ? ""
        : `inset(${sideTop ? R : 0}px ${s.width - (y + m - I) / F}px ${
            sideTop ? 0 : R
          }px ${(y - I) / F}px round ${M(F)})`,
    },
  };
}
