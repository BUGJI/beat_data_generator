/* ============================================================================
 * components.js — 液态玻璃交互组件
 * 每个组件：持有物理状态 -> 每帧 buildRender() 产出 WebGL 渲染元素 + 更新 DOM
 * 对照原文件：
 *   components/LiquidButton.kt / LiquidToggle.kt / LiquidSlider.kt / LiquidBottomTabs.kt
 * ========================================================================== */

window.Components = (() => {
  const P = window.Physics;
  const E = window.GlassEngine;

  const WHITE = [1, 1, 1, 1];
  const SHADOW_COLOR = [0, 0, 0, 0.05];
  const INNER_SHADOW_COLOR = [0, 0, 0, 0.15];
  /* 颜色矩阵在主题不变时完全恒定：缓存共享，避免每个按钮每帧分配新的 Float32Array。 */
  const BUTTON_COLOR_MATRIX = E.colorControls(0, 1, 1.65);
  const VIBRANCY_MATRIX = E.vibrancy();
  function B(a) {
    return [0, 0, 0, a];
  }
  function _hex(h, a) {
    return E.hexToRgba(h, a);
  }

  /* 主题 accent → [r,g,b,1]：按来源数组引用缓存，避免每帧重复分配。 */
  let accentRgbaSource = null;
  let accentRgbaCache = null;
  const FALLBACK_ACCENT_LIGHT = [0, 0.533, 1];
  const FALLBACK_ACCENT_DARK = [0, 0.533, 1];
  function accentRgba(acc) {
    if (acc !== accentRgbaSource || !accentRgbaCache) {
      accentRgbaSource = acc;
      accentRgbaCache = [acc[0], acc[1], acc[2], 1];
    }
    return accentRgbaCache;
  }

  /* ---------- 通用：读取「未施加 transform」的基准矩形 ----------
   * getBoundingClientRect() 会把 CSS transform 算进去，
   * 而 WebGL 侧又要自己施加一次缩放/位移 -> 双重形变。
   * 所以量尺寸前先把 transform 临时清掉。 */
  function baseRect(el) {
    const prev = el.style.transform;
    el.style.transform = "none";
    const r = el.getBoundingClientRect();
    el.style.transform = prev;
    return r;
  }

  /* 反解 CSS transform: translate(T) rotate(R) scale(S)（origin center）。
   * 传入变换后的轴对齐包围盒与 pose，返回未变换的基准矩形。
   * 旋转只来自 GlisseMenu 的收起回弹（小角度），包围盒反演条件数良好；
   * 接近 45° 时退回不旋转的近似。 */
  function poseBaseRect(box, p) {
    if (!p) return box;
    const rot = p.rot || 0;
    let w;
    let h;
    if (Math.abs(rot) > 1e-4) {
      const c = Math.abs(Math.cos(rot));
      const s = Math.abs(Math.sin(rot));
      const det = c * c - s * s;
      if (Math.abs(det) > 0.05) {
        const a = (box.width * c - box.height * s) / det;
        const b = (box.height * c - box.width * s) / det;
        w = a / p.sx;
        h = b / p.sy;
      } else {
        w = box.width / p.sx;
        h = box.height / p.sy;
      }
    } else {
      w = box.width / p.sx;
      h = box.height / p.sy;
    }
    return {
      left: box.left + box.width / 2 - p.tx - w / 2,
      top: box.top + box.height / 2 - p.ty - h / 2,
      width: w,
      height: h,
    };
  }

  /* 交互高光：pressProgress + 跟随手指的 position 弹簧 */
  class InteractiveHighlight {
    constructor() {
      this.specP = P.springConfig(0.5, 300, 0.001);
      this.specPos = P.springConfig(0.5, 300, 0.01);
      this._p = new P.SpringValue(0, this.specP);
      this._x = new P.SpringValue(0, this.specPos);
      this._y = new P.SpringValue(0, this.specPos);
      this.startPosition = [0, 0];
    }
    get pressProgress() {
      return this._p.value;
    }
    get offset() {
      return [
        this._x.value - this.startPosition[0],
        this._y.value - this.startPosition[1],
      ];
    }
    get position() {
      return [this._x.value, this._y.value];
    }
    get isAnimating() {
      return this._p.isAnimating || this._x.isAnimating || this._y.isAnimating;
    }
    update(now) {
      this._p.update(now);
      this._x.update(now);
      this._y.update(now);
    }
    down(pos, now) {
      this.startPosition = pos.slice();
      this._p.animateTo(1, this.specP, undefined, now);
      this._x.snapTo(pos[0]);
      this._y.snapTo(pos[1]);
    }
    move(pos) {
      this._x.snapTo(pos[0]);
      this._y.snapTo(pos[1]);
    }
    up(now) {
      this._p.animateTo(0, this.specP, undefined, now);
      this._x.animateTo(this.startPosition[0], this.specPos, undefined, now);
      this._y.animateTo(this.startPosition[1], this.specPos, undefined, now);
    }
  }

  /* ---------- 通用：pointer -> drag 手势（对齐 detectDragGestures） ----------
   * Compose 的 detectDragGestures 在超过 touch slop（≈8dp）之前不算拖拽：
   * 纯点击不触发 onDragStart/onMove，onEnd(拖拽过) 才为 true。
   * 这正是 BottomTabs「点击后被 onDragStopped 弹回旧 tab」的根因修复。 */
  const TOUCH_SLOP = 8;
  /* 全局兜底收口：指针在元素外松开 / 窗口失焦 / 元素被隐藏导致 pointer capture 丢失时，
   * 元素自己收不到 pointerup，按压缩放弹簧就会永远停在放大态（分段器 thumb 一直鼓着，
   * 看上去像两层胶囊）。window 捕获阶段统一结束所有还处于 active 的 bindDrag。 */
  const activeBinds = new Set();
  if (typeof window !== "undefined" && !window.__lgBindDragGlobal) {
    window.__lgBindDragGlobal = true;
    const sweep = (e) => {
      for (const fn of Array.from(activeBinds)) fn(e);
    };
    window.addEventListener("pointerup", sweep, true);
    window.addEventListener("pointercancel", sweep, true);
    window.addEventListener("blur", () =>
      sweep({ type: "pointercancel", clientX: 0, clientY: 0, pointerId: -1 }),
    );
    document.addEventListener("visibilitychange", () => {
      if (document.hidden)
        sweep({ type: "pointercancel", clientX: 0, clientY: 0, pointerId: -1 });
    });
  }

  function bindDrag(el, handlers) {
    let active = false,
      dragging = false,
      lastX = 0,
      lastY = 0,
      accX = 0,
      accY = 0,
      pointerId = -1;
    let rect = null;
    const ac = new AbortController();
    const opts = { signal: ac.signal };
    const end = (e) => {
      if (!active) return;
      active = false;
      activeBinds.delete(end);
      const pid =
        e && e.pointerId !== undefined && e.pointerId >= 0
          ? e.pointerId
          : pointerId;
      pointerId = -1;
      try {
        if (pid >= 0) el.releasePointerCapture(pid);
      } catch (_) {}
      handlers.onEnd?.(e, dragging);
    };
    el.addEventListener(
      "pointerdown",
      (e) => {
        // Only primary button/touch drives press/drag; right-click opens the
        // native button's context menu without starting a glass press.
        if (e.button !== 0) return;
        active = true;
        dragging = false;
        pointerId = e.pointerId;
        activeBinds.add(end);
        el.setPointerCapture(e.pointerId);
        lastX = e.clientX;
        lastY = e.clientY;
        accX = 0;
        accY = 0;
        // 命中/坐标基准只量一次：pointermove 里反复 getBoundingClientRect()
        // 等于每个输入事件都强制一次同步布局，是拖动卡顿的常见来源。
        rect = el.getBoundingClientRect();
        handlers.onStart?.([e.clientX - rect.left, e.clientY - rect.top], e);
      },
      opts,
    );
    el.addEventListener(
      "pointermove",
      (e) => {
        if (!active) return;
        const dx = e.clientX - lastX,
          dy = e.clientY - lastY;
        lastX = e.clientX;
        lastY = e.clientY;
        accX += dx;
        accY += dy;
        if (!dragging) {
          if (Math.hypot(accX, accY) < TOUCH_SLOP) return;
          dragging = true;
          rect = el.getBoundingClientRect();
          handlers.onDragStart?.(
            [e.clientX - rect.left, e.clientY - rect.top],
            e,
          );
          // 对齐 Compose detectDragGestures：越过 touch slop 之后立刻把这段位移
          // 补给 onDrag（源码里是 onDrag(drag, overSlop)）。以前这里把前面
          // 累计的 8px 直接丢掉，手指挪了 8px 内容才开始动 —— 手感就是「迟半拍」。
          if (accX !== 0 || accY !== 0) {
            handlers.onMove?.(
              [accX, accY],
              [e.clientX - rect.left, e.clientY - rect.top],
              e,
            );
          }
          return;
        }
        if (dx === 0 && dy === 0) return;
        handlers.onMove?.(
          [dx, dy],
          [e.clientX - rect.left, e.clientY - rect.top],
          e,
        );
      },
      opts,
    );
    el.addEventListener("pointerup", end, opts);
    el.addEventListener("pointercancel", end, opts);
    /* capture 被系统回收（元素 display:none / 指针被别处抢走）时不会再来 pointerup，
     * 这里按取消收口，避免按压态卡死。 */
    el.addEventListener(
      "lostpointercapture",
      (e) => {
        end({
          type: "pointercancel",
          clientX: 0,
          clientY: 0,
          pointerId: e.pointerId,
        });
      },
      opts,
    );
    /* 组件销毁时中止所有监听、释放指针捕获并摘掉全局兜底表，避免拖拽中销毁泄漏闭包。 */
    return () => {
      const wasActive = active;
      active = false;
      const pid = pointerId;
      pointerId = -1;
      activeBinds.delete(end);
      ac.abort();
      if (wasActive && pid >= 0) {
        try {
          el.releasePointerCapture(pid);
        } catch (_) {}
      }
    };
  }

  /* =========================================================================
   * LiquidButton
   * effects: vibrancy, blur(2dp), lens(12dp, 24dp)
   * onDrawSurface: drawRect(tint, Hue) + drawRect(tint@0.75) / drawRect(surfaceColor)
   * layerBlock: maxOffset*tanh(0.05*offset/maxOffset) 平移 + 拖拽形变
   * InteractiveHighlight: 触摸光晕
   * ======================================================================= */
  class LiquidButton {
    constructor(ctx, opts) {
      this.ctx = ctx; // { host, engine, register }
      this.opts = Object.assign(
        {
          label: "",
          tint: null,
          surfaceColor: null,
          isInteractive: true,
          height: 48,
          fontSize: 15,
          textColor: "#000",
          padH: 16,
          onClick: null,
          align: null,
          extraClass: "",
          z: 0,
          /* 圆角：null = 胶囊（原版按钮就是胶囊）。BDG 有些按钮自带方角
           * （.icon-btn 8px / .add-btn 8px），玻璃壳必须跟它一致，否则玻璃是
           * 圆的、图标底是方的，看着像两层叠在一起。 */
          radius: null,
        },
        opts,
      );
      this.z = this.opts.z;
      this.el = document.createElement("div");
      this.el.className = `lg-button ${this.opts.extraClass}`;
      this.el.style.height = `${this.opts.height}px`;
      this.el.style.padding = `0 ${this.opts.padH}px`;
      this.el.innerHTML = `<span class="lg-button-text">${this.opts.label}</span>`;
      const span = this.el.firstChild;
      span.style.fontSize = `${this.opts.fontSize}px`;
      span.style.color = this.opts.textColor;
      // 文字视觉由 WebGL layer 贴图绘制（原版 content 在 graphicsLayer 内与玻璃同变换，
      // 拖拽/形变时文字跟着玻璃走）。DOM span 只保留测量与命中，视觉隐藏，
      // 避免 DOM 与 WebGL 帧率不同步时「文字跑出按钮」。
      span.style.visibility = "hidden";
      ctx.host.appendChild(this.el);

      // 标签文字贴图（惰性创建：普通界面按钮没有 WebGL 文字，不需要 canvas/纹理）
      LiquidButton._uid = (LiquidButton._uid || 0) + 1;
      this._texKey = `btn_label_${LiquidButton._uid}`;
      this._texCanvas = null;
      this._texCtx = null;
      this._texSig = "";
      this._labelFont = "";
      this._pose = null;

      this.highlight = new InteractiveHighlight();
      this._isDown = false;
      this._cleanupDrag = null;

      if (this.opts.isInteractive) {
        this._cleanupDrag = bindDrag(this.el, {
          onStart: (pos) => {
            this._isDown = true;
            this._wasDragging = false;
            this.highlight.down(pos, performance.now());
          },
          onMove: (delta, pos) => {
            this.highlight.move(pos);
            this._delta = delta;
          },
          onEnd: (_e, wasDragging) => {
            this._isDown = false;
            /* 拖拽过的松手不算点击：用户把按钮拽出形变再放回，手指可能正好
             * 还落在按钮内部 —— 浏览器随后仍会派发一次 click。不拦住的话
             * 「拖一下」就等于「点一下」（切换状态、变蓝、回原位），而且看不到
             * 回弹动画（状态一变就重画了）。 */
            this._wasDragging = !!wasDragging;
            this.highlight.up(performance.now());
            this._delta = [0, 0];
          },
        });
        this.el.addEventListener("click", (e) => {
          if (this._wasDragging) {
            this._wasDragging = false;
            /* 吞掉这次 click：既挡住本地 onClick，也别让它冒泡到原生按钮。 */
            e.preventDefault();
            e.stopPropagation();
            return;
          }
          this.ctx.haptic?.();
          if (this.opts.onClick) this.opts.onClick(e);
        });
      }
    }

    get isAnimating() {
      // While held (even after the press spring settles) the glass follows the
      // finger; keep driving frames so the drag offset/deform stays responsive.
      return this._isDown || this.highlight.isAnimating;
    }

    _offsetTan(rect) {
      // 必须一直读弹簧值：InteractiveHighlight.up() 里 offset 是
      // positionAnimation.animateTo(startPosition)，松手后弹簧回 0（欠阻尼 0.5/300，
      // 会轻微过冲再回中）。之前在 _isDown === false 时直接返回 [0,0]，
      // 松手那一瞬间位移跳零 —— 就是「拖走放开后没有回弹，直接生生回去」。
      const o = this.highlight.offset;
      const maxOffset = Math.min(rect.width, rect.height);
      return [
        maxOffset * P.tanh((0.05 * o[0]) / maxOffset),
        maxOffset * P.tanh((0.05 * o[1]) / maxOffset),
      ];
    }

    /* 读取未施加形变的基准矩形，但不清空 transform：
     * 清 transform -> 量 -> 还原 每帧会让浏览器强制样式/布局重算。
     * 从当前包围盒 + pose（translate/rotate/scale）反解，见 poseBaseRect。 */
    _baseRect() {
      return poseBaseRect(this.el.getBoundingClientRect(), this._pose);
    }

    /* 标签文字贴图：白字（或内置图标）画在透明 canvas 上，渲染时用 tint 上色
     * （ColorFilter.tint = 常量 RGB 替换 + alpha 保留）。 */
    _renderLabel(dpr, rect) {
      const icon = this.opts.icon || "";
      const iconSize =
        this.opts.iconSize || Math.min(rect.width, rect.height) * 0.5555556;
      let font = "";
      if (!icon) {
        if (!this._labelFont) {
          const span = this.el.firstChild;
          const cs = getComputedStyle(span);
          const fw =
            cs.fontWeight &&
            cs.fontWeight !== "normal" &&
            cs.fontWeight !== "400"
              ? `${cs.fontWeight} `
              : "";
          this._labelFont = `${fw + cs.fontSize} ${cs.fontFamily}`;
        }
        font = this._labelFont;
      }
      const sig =
        dpr +
        "|" +
        rect.width.toFixed(1) +
        "|" +
        rect.height.toFixed(1) +
        "|" +
        (icon
          ? `icon:${icon}:${iconSize.toFixed(2)}`
          : `${font}|${this.opts.label}`);
      if (sig === this._texSig) return;
      this._texSig = sig;
      if (!this._texCanvas) {
        this._texCanvas = document.createElement("canvas");
        this._texCtx = this._texCanvas.getContext("2d");
      }
      const cv = this._texCanvas;
      cv.width = Math.max(1, Math.round(rect.width * dpr));
      cv.height = Math.max(1, Math.round(rect.height * dpr));
      const ctx = this._texCtx;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, rect.width, rect.height);
      ctx.fillStyle = "#ffffff";
      ctx.strokeStyle = "#ffffff";
      if (icon) {
        ctx.save();
        ctx.translate(rect.width / 2, rect.height / 2);
        ctx.translate(-iconSize / 2, -iconSize / 2);
        if (icon === "close") {
          const s = iconSize / 24;
          ctx.scale(s, s);
          ctx.lineWidth = 1.5;
          ctx.lineCap = "round";
          ctx.lineJoin = "round";
          ctx.beginPath();
          ctx.moveTo(18, 6);
          ctx.lineTo(6, 18);
          ctx.moveTo(6, 6);
          ctx.lineTo(18, 18);
          ctx.stroke();
        } else if (icon === "sidebar") {
          const s = iconSize / 18;
          ctx.scale(s, s);
          ctx.lineWidth = 1.5;
          ctx.lineCap = "round";
          ctx.lineJoin = "round";
          ctx.beginPath();
          ctx.roundRect(2.25, 3.75, 13.5, 10.5, 2.75);
          ctx.stroke();
          ctx.beginPath();
          ctx.moveTo(6.75, 3.75);
          ctx.lineTo(6.75, 14.25);
          ctx.stroke();
        }
        ctx.restore();
      } else {
        ctx.font = font;
        ctx.textAlign = "center";
        ctx.textBaseline = "middle";
        // .lg-button 是 inline-flex 居中 —— 文字画在按钮中心
        ctx.fillText(this.opts.label, rect.width / 2, rect.height / 2 + 0.5);
      }
      this.ctx.engine.setLayerTexture(this._texKey, cv);
      if (this.ctx.engineTop)
        this.ctx.engineTop.setLayerTexture(this._texKey, cv);
    }
    buildRender() {
      const now = performance.now();
      this.highlight.update(now);
      const rect = this._baseRect();
      if (rect.width < 1 || rect.height < 1) return [];
      const hostRect = this.ctx.host.getBoundingClientRect();
      const r = [
        rect.left - hostRect.left,
        rect.top - hostRect.top,
        rect.width,
        rect.height,
      ];

      const o = this._offsetTan(rect);
      const h = rect.height;
      const progress = this.highlight.pressProgress;
      // 原版：scale = lerp(1, 1 + 4dp/height, progress)，maxDragScale = 4dp/height
      // dp 与 CSS px 在本项目 1:1，所以这里不再乘 dpr（之前乘了导致形变翻倍）
      const scaleBase = P.lerp(1, 1 + 4 / h, progress);
      const maxDragScale = 4 / h;
      const off = this.highlight.offset;
      const maxDim = Math.max(rect.width, rect.height);
      const angle = Math.atan2(off[1], off[0]);
      const sw = Math.min(rect.width / h, 1);
      const sh = Math.min(h / rect.width, 1);
      const sx =
        scaleBase +
        maxDragScale * Math.abs((Math.cos(angle) * off[0]) / maxDim) * sw;
      const sy =
        scaleBase +
        maxDragScale * Math.abs((Math.sin(angle) * off[1]) / maxDim) * sh;

      // Optional external 2D pose used by GlisseMenu's close rebound: the
      // whole WebGL glass + native DOM content get the same push/tilt/squash,
      // so the icon never detaches from the glass while it rebounds.
      const mp = this._morphPose;
      const pTx = o[0] + (mp ? mp.tx || 0 : 0);
      const pTy = o[1] + (mp ? mp.ty || 0 : 0);
      const pRot = mp ? mp.rot || 0 : 0;
      const pSx = sx * (mp && mp.sx !== undefined ? mp.sx : 1);
      const pSy = sy * (mp && mp.sy !== undefined ? mp.sy : 1);

      const oTint = this.opts.tint;
      let surf = null;
      if (this.opts.surfaceColor) {
        const sc = this.opts.surfaceColor;
        surf = { color: sc, alpha: sc[3] === undefined ? 1 : sc[3] };
      } else if (oTint) {
        /* 原版: drawRect(tint, BlendMode.Hue) 然后 drawRect(tint.copy(alpha = 0.75f))
         * 注意：Hue 混合会保留背景亮度 —— 深色面板上就把 accent 压成一块暗青
         * （「导入音频」按钮发暗的根因）。BDG 的主按钮要的是参考页那种鲜亮蓝，
         * 所以这里直接做常量色 alpha 叠加（hue: false），让 accent 保持本色。
         * 第 4 位当 alpha 用（由 buttonMaterial 按短边/档位算好）。 */
        surf = {
          color: oTint,
          alpha: oTint[3] === undefined ? 0.75 : oTint[3],
          hue: false,
        };
      }

      /* 原版 lens(12dp, 24dp) / blur(2dp) 是按 48dp 按钮标定的 —— amount 24
       * 正好等于按钮半径，折射只吃边缘一圈。BDG 的走带按钮是 26~40px，照搬这
       * 组数就把整块玻璃都塞进了透镜边缘：深底上采样不出层次，退化成一枚灰盘。
       * 唯一正确的移植方式是按短边/48 等比缩放，量纲才跟原版一致。 */
      const k = Math.min(rect.width, rect.height) / 48;
      /* 圆角：胶囊 / 指定半径。给方角按钮（.icon-btn / .add-btn 这类 8px）传
       * radius 时夹到短边一半，保证永远画不出尖角怪形。 */
      const rad =
        this.opts.radius == null
          ? Math.min(rect.width, rect.height) / 2
          : Math.min(this.opts.radius, Math.min(rect.width, rect.height) / 2);
      // Rotation grows the transformed bounding box up to max(w*sx, h*sy)*|sin(rot)|.
      const rotPad = mp
        ? Math.max(rect.width * Math.abs(pSx), rect.height * Math.abs(pSy)) *
          Math.abs(Math.sin(pRot))
        : 0;
      const glass = {
        type: "glass",
        rect: r,
        z: this.z,
        radii: [rad, rad, rad, rad],
        transform: { tx: pTx, ty: pTy, rot: pRot, sx: pSx, sy: pSy },
        lens: { height: 12 * k, amount: 24 * k, depth: false, chroma: false },
        blur: 2 * k,
        colorMatrix: BUTTON_COLOR_MATRIX,
        /* 细 rim 亮环：与参考页按钮的玻璃边缘一致，跟随形变后的圆角。 */
        rim: {
          shine: 0.16,
          width: Math.max(
            0.8,
            Math.min(1.5, Math.min(rect.width, rect.height) * 0.04),
          ),
        },
        surface: surf,
        alpha: 1,
        // pad 必须 > lens.amount + 拖拽位移（位移走 transform，viewport 不跟随，
        // 否则折射采样被 FBO 边界 clamp 出框线/裂缝）。
        pad:
          Math.ceil((24 + 24 + 16) * k) +
          Math.ceil(Math.abs(pTx) + Math.abs(pTy)) +
          Math.ceil(rotPad),
      };

      // DOM 内容跟随形变（文字视觉已搬进 WebGL，这里同步 DOM 命中区，
      // 让点击/命中区域跟着玻璃走）
      this._pose = { tx: pTx, ty: pTy, rot: pRot, sx: pSx, sy: pSy };
      this.el.style.transform = `translate(${pTx}px,${pTy}px) rotate(${pRot}rad) scale(${pSx},${pSy})`;

      // 标签文字 layer：仅在有文字/内置图标时创建并绘制。
      // 普通界面按钮的文字由 DOM 画在玻璃之上，走 WebGL 的是空 label —— 之前每颗
      // 按钮都上传空纹理、额外产生一个 layer 元素（每次整屏合成 + 额外 draw call）。
      let labelLayer = null;
      if (this.opts.label || this.opts.icon) {
        this._renderLabel(this.ctx.engine.dpr || 1, rect);
        labelLayer = {
          type: "layer",
          z: this.z + 0.05,
          rect: [
            r[0] + r[2] / 2 + pTx - (r[2] * pSx) / 2,
            r[1] + r[3] / 2 + pTy - (r[3] * pSy) / 2,
            r[2] * pSx,
            r[3] * pSy,
          ],
          texture: this._texKey,
          tint: this.opts.textColor || [0, 0, 0, 1],
          pad: 0,
        };
      }

      // 交互高光（Plus 混合的径向光晕）。
      // 高光必须画在「按钮当前所在位置」：源码 InteractiveHighlight 的
      // drawWithContent 与画布同变换，按钮被 layerBlock 拖走时高光跟着走。
      // 之前 rect 用的是未变换的 r —— 手指拖开时玻璃跑了、高光留在原地，
      // 原位置就留下一块 8% 白亮的圆角矩形，也就是用户看到的「印子」。
      const tx0 = r[0] + r[2] / 2 + pTx,
        ty0 = r[1] + r[3] / 2 + pTy;
      const tw = r[2] * pSx,
        th = r[3] * pSy;
      const touchRect = [tx0 - tw / 2, ty0 - th / 2, tw, th];
      const touchR = Math.min(tw, th) / 2;
      // 手指坐标同样按「原始 rect -> 变换后 rect」映射，
      // 源码里是 position.x.fastCoerceIn(0f, size.width)，即夹在按钮内。
      const u0 =
        P.clamp(this.highlight.position[0], 0, rect.width) /
        Math.max(rect.width, 1);
      const v0 =
        P.clamp(this.highlight.position[1], 0, rect.height) /
        Math.max(rect.height, 1);
      const touch =
        this.highlight.pressProgress > 0.01
          ? {
              type: "touch",
              rect: touchRect,
              z: this.z + 0.1,
              radii: [touchR, touchR, touchR, touchR],
              touchPos: [touchRect[0] + u0 * tw, touchRect[1] + v0 * th],
              touchRadius: Math.min(rect.width, rect.height) * 1.5,
              progress: this.highlight.pressProgress,
              baseAlpha: 0.08,
              glowAlpha: 0.15,
            }
          : null;

      const out = [glass];
      if (labelLayer) out.push(labelLayer);
      if (touch) out.push(touch);
      return out;
    }

    destroy() {
      this._cleanupDrag?.();
      this._cleanupDrag = null;
      this.ctx.engine?.deleteLayerTexture?.(this._texKey);
      this.ctx.engineTop?.deleteLayerTexture?.(this._texKey);
      if (this._texCanvas) {
        this._texCanvas.width = 0;
        this._texCanvas.height = 0;
      }
      this._texCanvas = null;
      this._texCtx = null;
      this.el.remove();
    }
  }

  /* =========================================================================
   * LiquidToggle
   * Track: 64x28 capsule, lerp(trackColor, accentColor, fraction)
   * Thumb: 40x24 capsule, translationX=lerp(2dp, 2dp+20dp, fraction)
   * pressProgress 驱动: blur 8dp*(1-p), lens(5dp*p,10dp*p,chroma), ambient 高光
   * ======================================================================= */
  class LiquidToggle {
    constructor(ctx, opts) {
      this.ctx = ctx;
      this.opts = Object.assign(
        { selected: false, onChange: null, width: 64, inCard: false, z: 0 },
        opts,
      );
      this.z = this.opts.z;
      this.selected = this.opts.selected;
      this.el = document.createElement("div");
      this.el.className = "lg-toggle";
      this.el.style.width = `${this.opts.width}px`;
      this.el.style.height = "28px";
      this.el.innerHTML =
        '<div class="lg-toggle-track"></div><div class="lg-toggle-thumb"></div>';
      ctx.host.appendChild(this.el);
      this.thumb = this.el.querySelector(".lg-toggle-thumb");
      this.track = this.el.querySelector(".lg-toggle-track");

      this.drag = new P.DampedDragAnimation({
        initialValue: this.selected ? 1 : 0,
        valueRange: [0, 1],
        visibilityThreshold: 0.001,
        initialScale: 1,
        pressedScale: 1.5,
        onDragStopped: () => {
          if (this.drag.didDrag) {
            this.selected = this.drag.targetValue >= 0.5 ? 1 : 0;
            this.drag.didDrag = false;
          } else {
            this.selected = this.selected ? 0 : 1;
          }
          this.drag.animateToValue(this.selected, performance.now());
          this.opts.onChange?.(!!this.selected);
        },
        onDrag: (_size, delta) => {
          if (!this.drag.didDrag) this.drag.didDrag = delta[0] !== 0;
          const d = delta[0] / 20; // dragWidth = 20dp
          this.drag.updateValue(
            P.clamp(this.drag.targetValue + d, 0, 1),
            performance.now(),
          );
        },
      });

      this._cleanupDrag = bindDrag(this.thumb, {
        onStart: (pos, e) => {
          e.stopPropagation();
          this.drag.onDragStart(pos, performance.now());
        },
        onMove: (delta) =>
          this.drag.onDragMove([0, 0], delta, performance.now()),
        onEnd: () => this.drag.onDragStop(performance.now()),
      });
      // 点击轨道切换
      this.el.addEventListener("click", (e) => {
        if (e.target === this.thumb) return;
        this.selected = this.selected ? 0 : 1;
        this.drag.animateToValue(this.selected, performance.now());
        this.opts.onChange?.(!!this.selected);
      });
    }

    get isAnimating() {
      return this.drag.isAnimating;
    }

    setSelected(v, now) {
      this.selected = v ? 1 : 0;
      this.drag.animateToValue(this.selected, now || performance.now());
    }

    buildRender() {
      const now = performance.now();
      this.drag.update(now);
      const f = this.drag.value;
      const rect = this.el.getBoundingClientRect();
      const hostRect = this.ctx.host.getBoundingClientRect();
      const base = [rect.left - hostRect.left, rect.top - hostRect.top];

      // 轨道：lerp(trackColor, accentColor, fraction) —— 原版 drawBehind 画在 Capsule 里
      // 亮色 trackColor = #787878.copy(0.2f)，accent = #34C759；暗色 trackColor = #787880.copy(0.36f)
      const isLight = this.ctx.isLight ? this.ctx.isLight() : true;
      const trackBase = isLight
        ? [0.471, 0.471, 0.471, 0.2]
        : [0.471, 0.471, 0.502, 0.36];
      const accent = isLight
        ? [0.204, 0.78, 0.353, 1]
        : [0.188, 0.818, 0.345, 1]; // #34C759 / #30D158
      const tc = [
        P.lerp(trackBase[0], accent[0], f),
        P.lerp(trackBase[1], accent[1], f),
        P.lerp(trackBase[2], accent[2], f),
        P.lerp(trackBase[3], accent[3], f),
      ];

      const p = this.drag.pressProgress;
      const thumbW = 40,
        thumbH = 24;
      const tx = P.lerp(2, 2 + 20, f);
      const [sxg, syg] = P.velocityStretch(
        this.drag.scaleX,
        this.drag.scaleY,
        this.drag.velocity,
        50,
      );

      this.thumb.style.transform = `translateX(${tx}px) scale(${this.drag.scaleX},${this.drag.scaleY})`;
      // DOM track 保持透明；颜色完全由 WebGL solid 层渲染。

      const trackEl = {
        type: "solid",
        z: this.z,
        rect: [base[0], base[1], 64, 28],
        radii: [14, 14, 14, 14],
        color: tc,
      };

      /* 源码里 thumb 的 backdrop 是
       *   rememberCombinedBackdrop(backdrop, rememberBackdrop(trackBackdrop){ scale(...) })
       * 第二项是「把轨道图层缩到 0.75 再画一遍」。但它是**同一颜色的图层再叠一次**：
       * thumb 和下层的 track 本来就重叠，f=1（绿色不透明）时绿叠绿 = 完全不可见；
       * f=0（灰 20%）时灰叠灰 = 228→206，于是环内出现一块**硬边的深色小胶囊**，
       * 看着像「另外画了个缩回去的底子」。真机放大图里环内那块其实就是轨道本身
       * 透过玻璃被压出来的形状，不是硬边副本。
       * 所以这里不再额外画缩放副本，thumb 只折射真实场景（card + track），
       * 由 lens 产生边缘挤压与色散 —— 真机环内色块高度 ≈ 轨道原高 28dp、
       * 上下各露约 4dp 白色（实测）。 */

      /* ↑ 上面那段结论是错的，源码照抄如下：
       *   drawBackdrop(backdrop = rememberCombinedBackdrop(
       *       backdrop,                                         // ① 场景
       *       rememberBackdrop(trackBackdrop) { drawBackdrop -> // ② track 图层
       *           val progress = pressProgress
       *           scale(lerp(2f/3f, 0.75f, progress),
       *                 lerp(0f, 0.75f, progress)) { drawBackdrop() }
       *       }
       *   ))
       * 两条都要照做：
       * ① 场景这一项【不含 track】。卡片外是 scaffold 的壁纸层；卡片内
       *    ToggleContent 直接传 rememberCanvasBackdrop { drawRect(white) }，
       *    就是一张纯白，什么都没有。所以卡片内的开关按下后是「白底 + 一条
       *    灰色的 track」，绝不是折射出卡片外的绿背景（之前传 'scene' 才那样）。
       * ② track 图层是缩到 0.75 后【画进 thumb 的 backdrop 画布】，跟着一起被
       *    lens 折射 —— 不是我上版当成「多画一层同色硬边」删掉的那种贴图。
       *    pivot 是 thumb 画布中心，所以缩完 track 在 thumb 里上下各留 1.5dp，
       *    这才是真机玻璃里那条「比轨道窄一圈的色带」的来源。
       * 因为 ① 不含 track，track 在整个折射源里只出现一次，
       * 「灰 0.2 叠两次 → 228 变 206」的硬边问题自然不存在。 */
      const sTX = P.lerp(2 / 3, 0.75, p);
      const sTY = P.lerp(0, 0.75, p);
      const cxT = thumbW / 2,
        cyT = thumbH / 2;
      // LayerBackdrop 先 translate(-offset) 再 drawLayer：track 原点在 thumb
      // 画布里的位置是 (-tx, -2)，缩放 pivot 是画布中心 (20, 12)。
      const lx = base[0] + tx + cxT + (-tx - cxT) * sTX;
      const ly = base[1] + 2 + cyT + (-2 - cyT) * sTY;
      const lw = 64 * sTX,
        lh = 28 * sTY;
      const backdropLayers = [];
      if (this.opts.inCard) {
        // rememberCanvasBackdrop { drawRect(backgroundColor = White) }
        backdropLayers.push({
          type: "solid",
          z: this.z,
          // 白层必须铺满：Compose 里 backdrop 画布之外是【透明】，合成时露出卡片
          // 自己的白；若只盖 thumb±24，lens 向内采样越过 24dp 就会采到卡片外的
          // 绿壁纸，thumb 边缘泛绿（之前就是这样）。
          // cardColor：原版卡片是不透明白底，BDG 的「卡片」是深色走带栏 —— 传
          // 面板色才是深色主题下的等价物，否则球内折射到壁纸 = 一个黑洞。
          rect: [-2000, -2000, 4000, 4000],
          radii: [0, 0, 0, 0],
          color: this.opts.cardColor || WHITE,
        });
      }
      if (lw > 0.5 && lh > 0.5) {
        const lr = Math.min(14 * sTX, lh / 2);
        backdropLayers.push({
          type: "solid",
          z: this.z,
          rect: [lx, ly, lw, lh],
          radii: [lr, lr, lr, lr],
          color: tc,
        });
      }

      const thumbEl = {
        type: "glass",
        z: this.z,
        backdrop: "wallpaper",
        backdropLayers,
        rect: [base[0] + tx, base[1] + 2, thumbW, thumbH],
        radii: [12, 12, 12, 12],
        transform: { tx: 0, ty: 0, rot: 0, sx: sxg, sy: syg },
        // 源码 lens(5dp*p, 10dp*p, chromaticAberration = true)：
        // refractionAmount 传负值 → 边缘向【内】采样 → 内容被放大到边缘。
        // 单位问题想清楚了：AGSL 的 coord 是「图层像素」，而图层是按下放大【之前】
        // 的 40×24 —— 也就是说 10dp 落到画布里就是 10dp，不该再乘 1.5。
        // 之前「折射率不够」其实是 backdrop 里只有一片纯绿（均匀色）根本折射不出
        // 结构，才靠 localUnits 强行加大；现在 backdrop 里有轨道图层，回归源码原值。
        lens: { height: 5 * p, amount: 10 * p, depth: false, chroma: 0.35 },
        blur: 8 * (1 - p),
        // 源码 Toggle 的 effects 只有 blur + lens，**没有 vibrancy()**。
        colorMatrix: null,
        // onDrawSurface { drawRect(Color.White.copy(alpha = 1f - progress)) }
        // 白色是不透明的、随按下淡出；按下到底时表面全透明，才看得见折射内容。
        surface: { color: WHITE, alpha: 1 - p },
        // 原版: Highlight.Ambient.copy(width/1.5, blurRadius/1.5, alpha = progress)
        highlight: {
          style: "ambient",
          width: 0.5 / 1.5,
          blur: 0.25 / 1.5,
          alpha: p,
          falloff: 1,
        },
        shadow: { color: SHADOW_COLOR, radius: 4, offset: [0, 4 / 6] },
        innerShadow: {
          color: INNER_SHADOW_COLOR,
          radius: 4 * p,
          offset: [0, 4 * p],
          alpha: p,
        },
        alpha: 1,
        pad: 16,
      };

      return [trackEl, thumbEl];
    }

    destroy() {
      this._cleanupDrag?.();
      this._cleanupDrag = null;
      this.el.remove();
    }
  }

  /* =========================================================================
   * LiquidSlider
   * Track 6dp, accent 6dp, thumb 40x24
   * translationX = (-w/2 + trackWidth*progress).coerceIn(-w/4, trackWidth-3w/4)
   * lens(10dp*p, 14dp*p, chroma), velocity/10 形变
   * ======================================================================= */
  class LiquidSlider {
    constructor(ctx, opts) {
      this.ctx = ctx;
      this.opts = Object.assign(
        {
          value: 0.5,
          min: 0,
          max: 1,
          step: 0.001,
          onChange: null,
          width: 220,
          inCard: false,
          z: 0,
        },
        opts,
      );
      this.z = this.opts.z;
      this.value = this.opts.value;
      this.el = document.createElement("div");
      this.el.className = "lg-slider";
      this.el.style.width = `${this.opts.width}px`;
      this.el.style.height = "24px";
      this.el.innerHTML =
        '<div class="lg-slider-trackbg"></div>' +
        '<div class="lg-slider-trackfill"></div>' +
        '<div class="lg-slider-thumb"></div>';
      ctx.host.appendChild(this.el);
      this.fill = this.el.querySelector(".lg-slider-trackfill");
      this.thumb = this.el.querySelector(".lg-slider-thumb");
      this.bg = this.el.querySelector(".lg-slider-trackbg");

      this.drag = new P.DampedDragAnimation({
        initialValue: this.value,
        valueRange: [this.opts.min, this.opts.max],
        visibilityThreshold: this.opts.step,
        initialScale: 1,
        pressedScale: 1.5,
        onDragStopped: () => {
          this.opts.onCommit?.(this.value);
        },
        onDrag: (_size, delta) => {
          const trackWidth = this.el.getBoundingClientRect().width;
          const range = this.opts.max - this.opts.min;
          const d = range * (delta[0] / trackWidth);
          this.value = P.clamp(
            this.drag.targetValue + d,
            this.opts.min,
            this.opts.max,
          );
          this.drag.updateValue(this.value, performance.now());
          this.opts.onChange?.(this.value);
        },
      });

      this._cleanupDrag = bindDrag(this.thumb, {
        onStart: (pos, e) => {
          e.stopPropagation();
          this.drag.onDragStart(pos, performance.now());
        },
        onMove: (delta) =>
          this.drag.onDragMove([0, 0], delta, performance.now()),
        onEnd: () => this.drag.onDragStop(performance.now()),
      });
    }

    get isAnimating() {
      return this.drag.isAnimating;
    }

    setValue(v, now) {
      this.value = P.clamp(v, this.opts.min, this.opts.max);
      this.drag.updateValue(this.value, now || performance.now());
    }

    buildRender() {
      const now = performance.now();
      this.drag.update(now);
      const rect = this.el.getBoundingClientRect();
      const hostRect = this.ctx.host.getBoundingClientRect();
      const base = [rect.left - hostRect.left, rect.top - hostRect.top];
      const trackWidth = rect.width;
      const prog = this.drag.progress;
      const p = this.drag.pressProgress;

      const thumbW = 40,
        thumbH = 24;
      let tx = -thumbW / 2 + trackWidth * prog;
      tx = P.clamp(tx, -thumbW / 4, trackWidth - (thumbW * 3) / 4);

      const [sxg, syg] = P.velocityStretch(
        this.drag.scaleX,
        this.drag.scaleY,
        this.drag.velocity,
        10,
      );
      this.thumb.style.transform = `translateX(${tx}px) scale(${this.drag.scaleX},${this.drag.scaleY})`;
      // DOM 轨道保持透明（背景画在 WebGL 的 solid 层），否则会盖在玻璃 thumb 上面 = 穿透。
      this.fill.style.width = "0px";

      const trackY = base[1] + (24 - 6) / 2;
      const accentSrc = this.ctx.accent
        ? this.ctx.accent()
        : FALLBACK_ACCENT_DARK;
      const accent = accentRgba(accentSrc);
      const trackEl = {
        type: "solid",
        z: this.z,
        rect: [base[0], trackY, trackWidth, 6],
        radii: [3, 3, 3, 3],
        color: [0.47, 0.47, 0.47, 0.2],
      };
      const fillEl = {
        type: "solid",
        z: this.z,
        rect: [base[0], trackY, trackWidth * prog, 6],
        radii: [3, 3, 3, 3],
        color: accent,
      };
      /* 源码 Slider 的 backdrop 与 Toggle 同构，但缩放终点不同：
       *   rememberCombinedBackdrop(backdrop,
       *     rememberBackdrop(trackBackdrop) { scale(lerp(2f/3f, 1f, p),
       *                                            lerp(0f, 1f, p)) {...} })
       * 即按下到底时 track 不缩放（1×1，和真实位置重合），松手时压到 2/3 × 0。
       * 卡片内 Slider 的 backdrop 同样是 rememberCanvasBackdrop { drawRect(white) }。
       * 所以这里也不能直接折射整页场景（否则白卡片里会透出卡片外的绿）。 */
      const sTX = P.lerp(2 / 3, 1, p);
      const sTY = P.lerp(0, 1, p);
      const cxT = thumbW / 2,
        cyT = thumbH / 2;
      const ty0 = trackY - base[1]; // track 相对 thumb 顶部 = 9dp
      const lx = base[0] + tx + cxT + (-tx - cxT) * sTX;
      const ly = base[1] + cyT + (ty0 - cyT) * sTY;
      const lw = trackWidth * sTX,
        lh = 6 * sTY;
      const backdropLayers = [];
      if (this.opts.inCard) {
        backdropLayers.push({
          type: "solid",
          z: this.z,
          // 白层必须铺满：Compose 里 backdrop 画布之外是【透明】，合成时露出卡片
          // 自己的白；若只盖 thumb±24，lens 向内采样越过 24dp 就会采到卡片外的
          // 绿壁纸，thumb 边缘泛绿（之前就是这样）。
          rect: [-2000, -2000, 4000, 4000],
          radii: [0, 0, 0, 0],
          color: WHITE,
        });
      }
      if (lw > 0.5 && lh > 0.5) {
        const lr = Math.min(3 * sTX, lh / 2);
        backdropLayers.push({
          type: "solid",
          z: this.z,
          rect: [lx, ly, lw, lh],
          radii: [lr, lr, lr, lr],
          color: [0.47, 0.47, 0.47, 0.2],
        });
        if (prog > 0) {
          backdropLayers.push({
            type: "solid",
            z: this.z,
            rect: [lx, ly, lw * prog, lh],
            radii: [lr, lr, lr, lr],
            color: accent,
          });
        }
      }

      const thumbEl = {
        type: "glass",
        z: this.z,
        // 与 DOM thumb 完全对齐：DOM 是 left:0 + translateX(tx)，WebGL rect 必须为 base+tx
        rect: [base[0] + tx, base[1], thumbW, thumbH],
        radii: [12, 12, 12, 12],
        transform: { tx: 0, ty: 0, rot: 0, sx: sxg, sy: syg },
        backdrop: "wallpaper",
        backdropLayers,
        // 源码 lens(10dp*p, 14dp*p, chromaticAberration = true)，amount 取负 → 放大
        // 单位同 Toggle：画布是缩放前的 40×24，10dp/14dp 原样传入。
        lens: { height: 10 * p, amount: 14 * p, depth: false, chroma: 0.35 },
        blur: 8 * (1 - p),
        // 同上：Slider 的 effects 也只有 blur + lens，不该叠 vibrancy
        colorMatrix: null,
        surface: { color: WHITE, alpha: 1 - p },
        highlight: {
          style: "ambient",
          width: 0.5 / 1.5,
          blur: 0.25 / 1.5,
          alpha: p,
          falloff: 1,
        },
        shadow: { color: SHADOW_COLOR, radius: 4, offset: [0, 4 / 6] },
        innerShadow: {
          color: INNER_SHADOW_COLOR,
          radius: 4 * p,
          offset: [0, 4 * p],
          alpha: p,
        },
        alpha: 1,
        pad: 16,
      };
      return [trackEl, fillEl, thumbEl];
    }

    destroy() {
      this._cleanupDrag?.();
      this._cleanupDrag = null;
      this.el.remove();
    }
  }

  /* =========================================================================
   * LiquidBottomTabs
   * 原版三层玻璃：
   *   1) container  64dp  vibrancy + blur(8) + lens(24,24) + surface(FAFAFA@0.4)
   *   2) 标签层      56dp  同上 + ColorFilter.tint(accent)，但整层 alpha(0) 不可见，
   *      只作为 backdrop 被 thumb 捕获 => 「选中标签是 accent 蓝」的真正来源
   *   3) thumb       56dp  lens(10p,14p,chroma) + highlight/shadow/innerShadow
   *      backdrop = combined(backdrop, tabsBackdrop) => 折射出那层蓝色标签
   *
   * Web 版复刻方式（关键）：
   *   · 标签内容必须画进 WebGL 的 backdrop（否则 DOM 在 canvas 之上，胶囊盖不住黑标签）
   *   · 黑色标签 = layer 图层（contentColor）
   *   · 蓝色标签 = 同一张贴图再叠一层 accent 染色，且只裁剪在 thumb 矩形内
   *   · thumb 玻璃随后绘制，折射 FBO => 蓝色从透镜里透出来
   * ======================================================================= */
  class LiquidBottomTabs {
    constructor(ctx, opts) {
      this.ctx = ctx;
      this.opts = Object.assign(
        {
          count: 3,
          selected: 0,
          onChange: null,
          tabs: null,
          labels: null,
          z: 0,
          height: 64,
          pad: 4,
          disabled: null,
          mount: null,
          // 内联分段（用户程序 A:\ADOFAI-Diffusion-0.2.0\gui\liquid\js\app.js mkSeg：
          // textOnly=true，纯文字不画图标，bar 高 44）。默认值 = 底部栏硬编码值，逐位不变。
          textOnly: false,
        },
        opts,
      );
      this.z = this.opts.z;
      this.tabs = this.opts.tabs || null;
      this.count = this.tabs
        ? this.tabs.length
        : this.opts.labels
          ? this.opts.labels.length
          : this.opts.count;
      this.selected = this.opts.selected;
      this.textOnly = !!this.opts.textOnly;
      /* 高度：底部栏 64 / 内联分段 44（用户程序 mkSeg: opts.height||44）。
       * 由调用方按原生 .liquid-tabs 实测高度传入（44px）。 */
      this.H = this.opts.barH || this.opts.height || 64;
      this.pad = this.opts.pad === undefined ? 4 : this.opts.pad;
      this.disabled = this.opts.disabled || null;
      this.el = document.createElement("div");
      this.el.className = `lg-bottomtabs lg-tabs-webgl${this.textOnly ? " lg-seg-inline" : ""}`;
      this.el.style.height = `${this.H}px`;
      this.tabEls = [];
      for (let i = 0; i < this.count; i++) {
        const t = document.createElement("div");
        t.className = "lg-tab";
        // 纯文字内联档：不建图标节点，标签独占整条高度并垂直居中（用户程序 712-715）
        t.innerHTML = this.textOnly
          ? '<div class="lg-tab-label"></div>'
          : '<div class="lg-tab-icon"></div><div class="lg-tab-label"></div>';
        t.querySelector(".lg-tab-label").textContent = this.labelAt(i);
        this.el.appendChild(t);
        this.tabEls.push(t);
        ((idx) =>
          t.addEventListener("click", () => {
            if (this._suppressClick) {
              this._suppressClick = false;
              return;
            }
            if (this.disabled && this.disabled.indexOf(idx) >= 0) return;
            this.select(idx, performance.now());
          }))(i);
      }
      this.thumb = document.createElement("div");
      this.thumb.className = "lg-bottomtabs-thumb";
      this.thumb.style.top = `${this.pad}px`;
      this.thumb.style.height = `${this.H - 2 * this.pad}px`;
      this.el.appendChild(this.thumb);
      (this.opts.mount || ctx.host).appendChild(this.el);

      // 标签层贴图（参考版 tabsBackdrop 的载体）：本体 1×（contentColor）、
      // 折射源 lerp(1,1.2,p)（accent 蓝）——同一份内容要两张贴图。
      LiquidBottomTabs._uid = (LiquidBottomTabs._uid || 0) + 1;
      this._texKey = `tabs_labels_${LiquidBottomTabs._uid}`;
      this._texCanvas = document.createElement("canvas");
      this._texCtx = this._texCanvas.getContext("2d");
      this._texSig = "";
      this._texKeyBig = `tabs_labels_big_${LiquidBottomTabs._uid}`;
      this._texCanvasBig = document.createElement("canvas");
      this._texCtxBig = this._texCanvasBig.getContext("2d");
      this._texSigBig = "";

      // 每个 tab 的图标（lucide SVG -> data URL，画进贴图）。异步加载完成后
      // 清掉签名，下一帧自动重画贴图；加载前先画和原版一致的小圆点兜底。
      this._icons = [];
      this._iconCount = 0;
      if (this.tabs && !this.textOnly) {
        for (let i = 0; i < this.count; i++) {
          const tab = this.tabs[i];
          if (!tab?.icon) continue;
          const img = new Image();
          img.onload = () => {
            if (!this._icons[i]) this._iconCount++;
            this._icons[i] = img;
            this._texSig = "";
            this._texSigBig = "";
          };
          img.src = tab.icon;
        }
      }

      this.drag = new P.DampedDragAnimation({
        initialValue: this.selected,
        valueRange: [0, Math.max(0, this.count - 1)],
        visibilityThreshold: 0.001,
        initialScale: 1,
        // 用户程序 components.js:763-764 原公式：(H+14)/(H-8)。
        // 底部栏 H=64 ⇒ 78/56=1.393；内联分段 H=44 ⇒ 58/36=1.611（同 app.js mkSeg 的 44px）。
        // 不做任何按高度特判。
        pressedScale: (this.H + 14) / (this.H - 8),
        onDragStopped: () => {
          const idx = Math.round(this.drag.targetValue);
          this.drag.animateToValue(idx, performance.now());
          this.select(idx, performance.now(), true);
        },
        onDrag: (_size, delta) => {
          this._suppressClick = true;
          // 宽度在按下时量一次，pointermove 里不要再 getBoundingClientRect()
          if (this._dragW === undefined)
            this._dragW = this.el.getBoundingClientRect().width;
          const tabW = (this._dragW - 2 * this.pad) / this.count;
          this.drag.updateValue(
            P.clamp(this.drag.targetValue + delta[0] / tabW, 0, this.count - 1),
            performance.now(),
          );
        },
      });
      this.highlight = new InteractiveHighlight();

      // 参考版：拖拽手势绑在整个 bar 上（长按任意 tab 都能拖动切换）。
      // 纯点击只走 onEnd 里按松手 x 坐标算命中，避免 onDragStopped 把点击覆盖回去。
      this._cleanupDrag = bindDrag(this.el, {
        onStart: (pos) => {
          this._dragW = this.el.getBoundingClientRect().width;
          this.highlight.down(pos, performance.now());
          this.drag.onDragStart(pos, performance.now());
        },
        onMove: (delta, pos) => {
          this.highlight.move(pos);
          this.drag.onDragMove([0, 0], delta, performance.now());
        },
        onEnd: (e, dragged) => {
          this._dragW = undefined;
          this.highlight.up(performance.now());
          if (e.type === "pointercancel") {
            // 取消（窗口失焦 / 元素被隐藏 / 拖出捕获丢失）：不能只 release ——
            // value 若停在半路，release 会一直等它靠近 target，thumb 永远卡在放大态。
            // 走 onDragStop：按最近档位落位并缩回。
            this.drag.onDragStop(performance.now());
            return;
          }
          if (dragged) {
            this.drag.onDragStop(performance.now());
            return;
          }
          // 纯点击：pointer capture 会把 click 重定向到 bar（tab 上的 click 监听
          // 收不到），这里按松手坐标手动算命中的 tab。
          const rect = this.el.getBoundingClientRect();
          const x = e.clientX - rect.left;
          if (x < 0 || x > rect.width) {
            // 松手落在 bar 外（贴边点击手抖出界）：也要把按下弹簧收回来，
            // 否则 thumb 会一直停在按下放大的样子（双层胶囊）。
            this.drag.animateToValue(
              Math.round(this.drag.targetValue),
              performance.now(),
            );
            return;
          }
          const tabW = (rect.width - 2 * this.pad) / this.count;
          const idx = P.clamp(
            Math.floor((x - this.pad) / tabW),
            0,
            this.count - 1,
          );
          this._suppressClick = true;
          if (this.disabled && this.disabled.indexOf(idx) >= 0) {
            this.drag.animateToValue(
              Math.round(this.drag.targetValue),
              performance.now(),
            );
            return;
          }
          this.select(idx, performance.now());
        },
      });
    }

    get isAnimating() {
      return this.drag.isAnimating || this.highlight.isAnimating;
    }

    labelAt(i) {
      if (this.tabs) return this.tabs[i]?.label || "";
      if (this.opts.labels) return this.opts.labels[i] || `Tab ${i + 1}`;
      return `Tab ${i + 1}`;
    }

    select(idx, now, silent) {
      this.selected = idx;
      if (!silent) this.drag.animateToValue(idx, now || performance.now());
      this.opts.onChange?.(idx);
    }

    /* 外部状态（原生控件）变化时把 thumb 弹过去，不触发 onChange 回写。 */
    setSelected(idx, now) {
      if (idx < 0 || idx >= this.count) return;
      if (
        idx === this.selected &&
        Math.abs(this.drag.targetValue - idx) < 0.001
      )
        return;
      this.selected = idx;
      this.drag.animateToValue(idx, now || performance.now());
    }

    /* 把贴图上传到本组件用到的所有 WebGL 上下文（底层 + 顶层叠加层；
     * 两张 canvas 是两个独立上下文，纹理不能共享）。 */
    _setTexture(key, cv) {
      this.ctx.engine.setLayerTexture(key, cv);
      if (this.ctx.engineTop) this.ctx.engineTop.setLayerTexture(key, cv);
    }

    _deleteTexture(key) {
      this.ctx.engine?.deleteLayerTexture?.(key);
      this.ctx.engineTop?.deleteLayerTexture?.(key);
    }

    /* 标签排版度量：getComputedStyle + getBoundingClientRect 都是同步布局开销，
     * bar 几何不变时这里直接复用。 */
    _measureLabels(bar) {
      const label0 = this.tabEls[0]?.querySelector(".lg-tab-label");
      if (!label0) return null;
      const key = `${bar.width.toFixed(1)}|${bar.height.toFixed(1)}|${bar.top.toFixed(1)}`;
      if (this._mKey === key) return this._m;
      const lr = label0.getBoundingClientRect();
      const labelH = lr.height;
      const labelCY = lr.top + labelH / 2 - bar.top;
      const cs = getComputedStyle(label0);
      const weight =
        cs.fontWeight && cs.fontWeight !== "normal" ? `${cs.fontWeight} ` : "";
      const font = `${weight + cs.fontSize} ${cs.fontFamily}`;
      // 内联纯文字档没有图标：内容组就是那行字，中心 = bar 中线（用户程序 838-843）。
      // 底部栏 textOnly=false 时公式与原来逐位一致。
      const baseIconH = this.textOnly ? 0 : 24;
      const baseGap = this.textOnly ? 0 : 2;
      const baseLabelH = labelH;
      const normalIconCY = this.textOnly
        ? labelCY
        : labelCY - (baseLabelH / 2 + baseGap + baseIconH / 2);
      const contentCY = this.textOnly
        ? bar.height / 2
        : (normalIconCY + labelCY) / 2; // 内容组中心（缩放锚点）
      this._m = {
        labelCY,
        labelH,
        font,
        weight,
        fontSize: parseFloat(cs.fontSize),
        family: cs.fontFamily,
        baseIconH,
        baseGap,
        baseLabelH,
        contentCY,
      };
      this._mKey = key;
      return this._m;
    }

    /* ---------- 标签层贴图（参考版 1:1） ----------
     * normal：本体 1×（白字/白图标，渲染时 tint contentColor）
     * big：折射源 lerp(1,1.2,p)（渲染时 tint accent 蓝）——被 thumb 折射进球内
     * 缩放中心是内容组中心 contentCY，图标和文字一起缩放，避免分离。 */
    _renderLabels(dpr, bar, tabW, scale, which) {
      const m = this._measureLabels(bar);
      if (!m) return;
      const big = which === "big";
      const cv = big ? this._texCanvasBig : this._texCanvas;
      const ctx = big ? this._texCtxBig : this._texCtx;
      const texKey = big ? this._texKeyBig : this._texKey;
      const sigSlot = big ? "_texSigBig" : "_texSig";
      // 按压进度是每帧变的弹簧值：量化到 0.1，避免每帧重建 canvas + 重传纹理
      const qScale = big ? Math.round(scale * 10) / 10 : 1;
      const sig =
        dpr +
        "|" +
        bar.width.toFixed(1) +
        "|" +
        bar.height.toFixed(1) +
        "|" +
        qScale +
        "|" +
        m.labelCY.toFixed(2) +
        "|" +
        m.labelH.toFixed(2) +
        "|" +
        m.font +
        "|" +
        this.count +
        "|" +
        this._iconCount +
        "|" +
        (this.textOnly ? 1 : 0);
      if (sig === this[sigSlot]) return;
      this[sigSlot] = sig;

      cv.width = Math.max(1, Math.round(bar.width * dpr));
      cv.height = Math.max(1, Math.round(bar.height * dpr));
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.clearRect(0, 0, cv.width, cv.height);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.fillStyle = "#ffffff";
      ctx.strokeStyle = "#ffffff";
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";

      // 用户程序 881-891：内容组（icon + gap + label）整体围绕 contentCY 缩放。
      // textOnly 时 iconH=0、gap=0，只剩那一行字以 bar 中线为中心缩放。
      const scale2 = qScale;
      const iconH = m.baseIconH * scale2;
      const labelH2 = m.baseLabelH * scale2;
      const scaledContentH = iconH + m.baseGap * scale2 + labelH2;
      const iconCY = m.contentCY - scaledContentH / 2 + iconH / 2;
      const labelCY2 = m.contentCY + scaledContentH / 2 - labelH2 / 2;
      const bigFont = big
        ? `${m.weight + m.fontSize * scale2}px ${m.family}`
        : m.font;

      for (let i = 0; i < this.count; i++) {
        const cx = this.pad + (i + 0.5) * tabW;
        if (!this.textOnly) {
          const icon = this._icons[i];
          if (icon) {
            const iw = icon.naturalWidth || 24,
              ih = icon.naturalHeight || 24;
            const fit = iconH / Math.max(iw, ih);
            const dw = iw * fit,
              dh = ih * fit;
            ctx.drawImage(icon, cx - dw / 2, iconCY - dh / 2, dw, dh);
          }
        }
        ctx.font = bigFont;
        ctx.textAlign = "center";
        ctx.textBaseline = "middle";
        const label = this.labelAt(i);
        const dim = this.disabled && this.disabled.indexOf(i) >= 0;
        if (dim) ctx.globalAlpha = 0.38;
        ctx.fillText(label, cx, labelCY2);
        if (dim) ctx.globalAlpha = 1;
      }
      this._setTexture(texKey, cv);
    }

    buildRender() {
      /* 下面是 A:\ADOFAI-Diffusion-0.2.0\gui\liquid\js\components.js 中
       * LiquidBottomTabs.buildRender() 的逐行移植（1:1）：
       *   container(玻璃胶囊) → touch(按压高光) → labels(本体文字)
       *   → labelsAccent(选中蓝字，裁到 thumb) → thumb(折射球)
       * thumb 的折射源 = 壁纸(+暗色压暗) + refrBar(蓝玻璃条) + refrLabels(蓝标签)，
       * 折射源绝不裁到 thumb —— 长按时球内文字是折射出来的，不会被裁没。 */
      const now = performance.now();
      this.drag.update(now);
      this.highlight.update(now);
      const rect = this.el.getBoundingClientRect();
      if (rect.width < 1) return [];
      const hostRect = this.ctx.host.getBoundingClientRect();
      const base = [rect.left - hostRect.left, rect.top - hostRect.top];
      const w = rect.width;
      const H = this.H,
        pad = this.pad;
      const TH = H - 2 * pad; // 胶囊高度
      const tabW = (w - 2 * pad) / this.count;
      const p = this.drag.pressProgress;
      const f = this.drag.value;

      const isLight = this.ctx.isLight ? this.ctx.isLight() : true;
      const containerColor = isLight
        ? [0.98, 0.98, 0.98, 0.55]
        : [0.07, 0.07, 0.07, 0.55];
      const accentSrc = this.ctx.accent
        ? this.ctx.accent()
        : isLight
          ? FALLBACK_ACCENT_LIGHT
          : FALLBACK_ACCENT_DARK;
      const accent = accentRgba(accentSrc);
      const contentColor = isLight ? [0, 0, 0, 1] : [1, 1, 1, 1];

      const dprE = this.ctx.engine.dpr || 1;
      this._renderLabels(dprE, rect, tabW, 1, "normal");
      // 隐藏副本的 content 走 lerp(1,1.2,p)；本体恒 1×
      const bigScale = P.lerp(1, 1.2, p);
      this._renderLabels(dprE, rect, tabW, bigScale, "big");

      const containerScale = P.lerp(1, 1 + 16 / w, p);
      const cw = w * containerScale;
      const chh = H * containerScale;
      // 整条磨砂 bar（container）——用户标注的 A，要保留，逐位与原版一致。
      const container = {
        type: "glass",
        z: this.z,
        rect: [base[0] + (w - cw) / 2, base[1] + (H - chh) / 2, cw, chh],
        radii: [
          (H / 2) * containerScale,
          (H / 2) * containerScale,
          (H / 2) * containerScale,
          (H / 2) * containerScale,
        ],
        transform: { tx: 0, ty: 0, rot: 0, sx: 1, sy: 1 },
        lens: { height: 24, amount: 24, depth: false, chroma: false },
        blur: 8,
        colorMatrix: VIBRANCY_MATRIX,
        surface: { color: containerColor, alpha: 0.55 },
        // 用户原版：整条 bar 始终 alpha=1 常驻（非玻璃文字区必须有 bar 底）。
        // 玻璃胶囊盖在 bar 上，胶囊内部由 thumb 自身折射层遮住最外层 bar。
        alpha: 1,
        pad: 64,
      };

      const tx = f * tabW + pad;
      // 用户程序 components.js:983 逐位一致：velocityStretch(..., 10)，不做 clamp/特判。
      const [sxg, syg] = P.velocityStretch(
        this.drag.scaleX,
        this.drag.scaleY,
        this.drag.velocity,
        10,
      );
      if (this._thumbW !== tabW) {
        this._thumbW = tabW;
        this.thumb.style.width = `${tabW}px`;
      }
      this.thumb.style.transform = `translateX(${tx}px) scale(${this.drag.scaleX},${this.drag.scaleY})`;

      const thumbRect = [base[0] + tx, base[1] + pad, tabW, TH];
      const thumbRad = TH / 2;

      // 标签层：先画黑色（contentColor），再画 accent 蓝版并裁剪到 thumb 矩形内。
      // thumb 玻璃随后折射 backdrop => 选中标签呈现 accent 蓝。
      const labels = {
        type: "layer",
        z: this.z + 0.2,
        rect: [base[0], base[1], w, H],
        texture: this._texKey,
        tint: contentColor,
        pad: 0,
      };
      const labelsAccent = {
        type: "layer",
        z: this.z + 0.4,
        rect: [base[0], base[1], w, H],
        texture: this._texKeyBig,
        tint: accent,
        clip: thumbRect,
        pad: 0,
      };

      // tabsBackdrop：折射源 = 蓝玻璃条 + 蓝标签（隐藏层，只作为 thumb 的折射源）。
      // refrBar 是用户标注的 C（玻璃主体质感），必须保留。
      const refrBar = {
        type: "glass",
        rect: [base[0], base[1] + pad, w, TH],
        radii: [thumbRad, thumbRad, thumbRad, thumbRad],
        lens: { height: 24 * p, amount: 24 * p, depth: false, chroma: false },
        blur: 8,
        colorMatrix: VIBRANCY_MATRIX,
        // 深色主题下不铺 surface（原本 深灰@0.4 会被 lens 放大成 B 的一部分灰块）；
        // 浅色主题保持用户程序原版逐位一致。
        surface: isLight ? { color: containerColor, alpha: 0.4 } : null,
        highlight: {
          style: "default",
          angle: Math.PI / 4,
          falloff: 1,
          width: 1.0,
          alpha: 1,
        },
        shadow: null,
        innerShadow: null,
        pad: 0,
      };
      const refrLabels = {
        type: "layer",
        rect: [base[0], base[1], w, H],
        texture: this._texKeyBig,
        tint: accent,
        // 折射源绝不 clip 到 thumb：裁了边缘线条就进不了透镜，球内只剩平色
        pad: 0,
      };
      // 用户程序原版：浅色主题 refrDim=null，深色主题生成黑色压暗垫。
      // 2026-12-17 第三轮：深色主题不再用纯黑压暗（纯黑会让胶囊内部变成死黑块），
      // 改用与页面背景一致的深灰，使 thumb 内部呈现「透出底色」的通透感（≈静置态）。
      const refrDim = isLight
        ? null
        : {
            type: "solid",
            rect: [base[0], base[1], w, H],
            color: [0.063, 0.067, 0.078, 1],
            radii: [0, 0, 0, 0],
          };

      // 2026-12-17：refrBar 必须保留（它提供 C 的描边高光/折射质感），
      // 只让它的 surface 在深色主题下不铺色；压暗垫加深到纯黑让 thumb 内部通透。
      // （详见下方 refrBar / refrDim 定义处的注释）
      const thumbBackdrop = (refrDim ? [refrDim] : []).concat([
        refrBar,
        refrLabels,
      ]);
      const thumbEl = {
        type: "glass",
        z: this.z + 0.6,
        backdrop: "wallpaper",
        backdropLayers: thumbBackdrop,
        rect: thumbRect,
        radii: [thumbRad, thumbRad, thumbRad, thumbRad],
        transform: { tx: 0, ty: 0, rot: 0, sx: sxg, sy: syg },
        // 用户程序 components.js:1050 逐位一致：lens(10p, 14p, chroma=true)。
        // 内联分段 44px 就是原程序 mkSeg 的同一尺寸（H=44 ⇒ TH=36），
        // 不按胶囊高度缩放、不降 chroma、不加任何特判。
        lens: { height: 10 * p, amount: 14 * p, depth: false, chroma: true },
        blur: 0,
        // 用户程序默认浅色主题：surface=黑@0.1，在白底上淡到看不见，所以没有 B。
        // BDG 深色主题原为白@0.1，在深底上铺出一层明显的灰底 = 用户标注要消掉的 B。
        // 深色主题直接不铺这层色，只留 lens 折射（C：玻璃质感 + 蓝字），对齐用户程序视觉。
        surface: isLight
          ? { color: [0, 0, 0, 1], alpha: 0.1 * (1 - p) + 0.03 * p }
          : null,
        highlight: {
          style: "default",
          angle: Math.PI / 4,
          falloff: 1,
          width: 1.2,
          alpha: p,
        },
        shadow: { color: [0, 0, 0, 0.1], radius: 24, offset: [0, 4], alpha: p },
        innerShadow: {
          color: B(0.15),
          radius: 8 * p,
          offset: [0, 8 * p],
          alpha: p,
        },
        alpha: 1,
        pad: 24,
      };

      // 静置画整条磨砂 bar；按住时深色主题 container 随按压淡出（只留玻璃胶囊），
      // 避免与外层 bar 轮廓错位叠成"两条 bar"。浅色主题保持原版 alpha=1。
      const els = [container];
      // 深色主题：按压高光(touch)的形状与整条 bar 同尺寸，按住时会在胶囊旁露出一条
      // 大圆角轮廓（用户看到的"第二条 bar 重叠"），所以深色下不画；浅色保持原版。
      if (isLight && this.highlight.pressProgress > 0.01) {
        // 交互高光必须和玻璃用同一块 rect（随 containerScale 缩放）
        const trx = base[0] + (w - cw) / 2;
        const try_ = base[1] + (H - chh) / 2;
        els.push({
          type: "touch",
          z: this.z + 0.1,
          rect: [trx, try_, cw, chh],
          radii: [
            (H / 2) * containerScale,
            (H / 2) * containerScale,
            (H / 2) * containerScale,
            (H / 2) * containerScale,
          ],
          touchPos: [
            trx + this.highlight.position[0] * containerScale,
            try_ + this.highlight.position[1] * containerScale,
          ],
          touchRadius: Math.min(w, H) * 1.5 * containerScale,
          progress: this.highlight.pressProgress,
          baseAlpha: 0.08,
          glowAlpha: 0.15,
        });
      }
      els.push(labels, labelsAccent, thumbEl);
      return els;
    }

    destroy() {
      this._cleanupDrag?.();
      this._cleanupDrag = null;
      this._deleteTexture(this._texKey);
      this._deleteTexture(this._texKeyBig);
      for (const cv of [this._texCanvas, this._texCanvasBig]) {
        if (cv) {
          cv.width = 0;
          cv.height = 0;
        }
      }
      this._texCanvas = null;
      this._texCanvasBig = null;
      this._texCtx = null;
      this._texCtxBig = null;
      this.el.remove();
    }
  }
  return {
    InteractiveHighlight,
    bindDrag,
    baseRect,
    poseBaseRect,
    LiquidButton,
    LiquidToggle,
    LiquidSlider,
    LiquidBottomTabs,
  };
})();
