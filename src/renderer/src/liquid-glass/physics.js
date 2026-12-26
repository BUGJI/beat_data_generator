/* ============================================================================
 * physics.js — 复刻 Compose Animation 的弹簧物理
 *
 * Compose 的 spring(dampingRatio, stiffness) 用微分方程解析解：
 *   ζ<1 欠阻尼: x(t)=e^(-ζωt)[x0·cos(ωd t)+((ζωx0+y0)/ωd)·sin(ωd t)]
 *   ζ=1 临界:  x(t)=(x0+(y0+ωx0)t)·e^(-ωt)
 *   ζ>1 过阻尼: x(t)=c1·e^(s1 t)+c2·e^(s2 t)
 * mass 固定为 1（Compose spring 默认），ω=√stiffness, γ=2√(stiffness)。
 * 这里逐项照搬，保证与 Android 的回弹手感一致。
 * ========================================================================== */

window.Physics = (() => {
  const EPS = 1e-6;

  function springConfig(damping, stiffness, visibilityThreshold) {
    return {
      damping: damping,
      stiffness: stiffness,
      visibilityThreshold:
        visibilityThreshold === undefined ? 0.01 : visibilityThreshold,
    };
  }

  /* 单个弹簧动画值，等价于 Compose Animatable + animateTo(spring) */
  class SpringValue {
    constructor(initial, config) {
      this.config = config;
      this.target = initial;
      this.value = initial;
      this.velocity = 0;
      this._x0 = 0;
      this._y0 = 0;
      this._elapsed = 0;
      this._animating = false;
      this._lastTs = 0;
    }

    // snapTo：立即改值，保留速度（Compose snapTo）
    snapTo(value, velocity) {
      this.value = value;
      this.target = value;
      this.velocity = velocity === undefined ? 0 : velocity;
      this._x0 = 0;
      this._y0 = this.velocity;
      this._elapsed = 0;
      this._animating = Math.abs(this.velocity) > EPS;
    }

    // animateTo：以当前 value/velocity 为初值向新目标弹射
    animateTo(target, config, initialVelocity, _now) {
      if (config) this.config = config;
      this.retarget(target, initialVelocity);
    }

    /* retarget：只换目标、重设初值，**不动时间轴**。
     * 之前 animateTo 会把 _lastTs 重置成「调用时刻」（通常是 pointermove 的时刻），
     * 紧跟其后的那一帧 dt≈0 -> 弹簧整帧不推进，下一帧才动。
     * 结果是每来一个 pointermove 就丢半帧位移：拖动时速度只有手指的一半，
     * 且呈「动一下、停一下」的节奏（用户说的不跟手 + 卡顿）。
     * 现在只重置解析解的起点（_elapsed），帧间隔由 update() 统一推进。 */
    retarget(target, initialVelocity) {
      this._x0 = this.value - target;
      this._y0 =
        initialVelocity === undefined ? this.velocity : initialVelocity;
      this.target = target;
      this._elapsed = 0;
      this._animating = true;
    }

    // 每帧推进，返回当前 value
    update(now) {
      if (this._lastTs === 0) {
        this._lastTs = now;
        return this.value;
      }
      const rawDt = (now - this._lastTs) / 1000;
      // 无论是否在动画中都要刷新 _lastTs：否则「停住一段时间后再重新启动」时
      // 会拿到一个巨大的 dt（或者被 animateTo 归零），重新起跳就跳帧/冻结。
      this._lastTs = now;
      if (!this._animating || rawDt <= 0) return this.value;
      // 解析解本身与步长无关：一帧只需求一次闭式解即可，不需要再细分子步。
      // 空闲时外层 rAF 会休眠，恢复后的第一帧 rawDt 可能是几秒甚至十几秒；
      // 上限按一帧（最多 30fps 的步长）推进，避免把整段弹簧动画一步跨完 ——
      // 以前上限 0.25s 会让滑条/按钮松手前「突然暴起」到按压终态。
      const dt = Math.min(rawDt, 1 / 30);
      this._elapsed += dt;
      this._solve(this._elapsed);
      const th = this.config.visibilityThreshold;
      if (
        Math.abs(this.value - this.target) < th &&
        Math.abs(this.velocity) < th * 10
      ) {
        this.value = this.target;
        this.velocity = 0;
        this._animating = false;
      }
      return this.value;
    }

    _solve(t) {
      const z = this.config.damping;
      const k = this.config.stiffness;
      const w = Math.sqrt(Math.max(k, EPS));
      const x0 = this._x0,
        y0 = this._y0;

      let x, v;
      if (z < 1 - EPS) {
        // 欠阻尼
        const wd = w * Math.sqrt(1 - z * z);
        const decay = Math.exp(-z * w * t);
        const A = x0;
        const B = (y0 + z * w * x0) / wd;
        const cos = Math.cos(wd * t),
          sin = Math.sin(wd * t);
        x = decay * (A * cos + B * sin);
        v =
          decay *
          (-z * w * (A * cos + B * sin) + (-A * wd * sin + B * wd * cos));
      } else if (z <= 1 + EPS) {
        // 临界阻尼
        const decay = Math.exp(-w * t);
        const A = x0,
          B = y0 + w * x0;
        x = (A + B * t) * decay;
        v = (B - w * (A + B * t)) * decay;
      } else {
        // 过阻尼
        const root = Math.sqrt(z * z - 1);
        const s1 = -w * (z + root),
          s2 = -w * (z - root);
        const c1 = (y0 - s2 * x0) / (s1 - s2);
        const c2 = x0 - c1;
        const e1 = Math.exp(s1 * t),
          e2 = Math.exp(s2 * t);
        x = c1 * e1 + c2 * e2;
        v = c1 * s1 * e1 + c2 * s2 * e2;
      }
      this.value = this.target + x;
      this.velocity = v;
    }

    get isAnimating() {
      return this._animating;
    }
  }

  /* ---------- DampedDragAnimation ----------
   * 照搬 utils/DampedDragAnimation.kt 的 5 组弹簧与形变公式
   */
  class DampedDragAnimation {
    constructor(opts) {
      this.initialValue = opts.initialValue || 0;
      this.valueRange = opts.valueRange || [0, 1];
      this.visibilityThreshold = opts.visibilityThreshold || 0.001;
      this.initialScale =
        opts.initialScale === undefined ? 1 : opts.initialScale;
      this.pressedScale =
        opts.pressedScale === undefined ? 1.5 : opts.pressedScale;
      this.onDragStarted = opts.onDragStarted || (() => {});
      this.onDragStopped = opts.onDragStopped || (() => {});
      this.onDrag = opts.onDrag || (() => {});

      const vt = this.visibilityThreshold;
      const _span = this.valueRange[1] - this.valueRange[0];
      this.specs = {
        value: springConfig(1, 1000, vt),
        velocity: springConfig(0.5, 300, vt * 10),
        press: springConfig(1, 1000, 0.001),
        scaleX: springConfig(0.6, 250, 0.001),
        scaleY: springConfig(0.7, 250, 0.001),
      };

      this._value = new SpringValue(this.initialValue, this.specs.value);
      this._vel = new SpringValue(0, this.specs.velocity);
      this._press = new SpringValue(0, this.specs.press);
      this._sx = new SpringValue(this.initialScale, this.specs.scaleX);
      this._sy = new SpringValue(this.initialScale, this.specs.scaleY);

      this.didDrag = false;
      this._velocityTracker = [];
      this._releasePending = false;
      this._pendingTarget = null;
    }

    get value() {
      return this._value.value;
    }
    /* targetValue = 「手指已经到过的目标」。
     * 拖动中的重定向先记在 _pendingTarget，等下一帧统一生效；
     * 这里必须先把 pending 也算进去，否则同一帧内连续两次 delta 会从同一个
     * 旧 base 出发，第二段位移直接丢失（Toggle/Slider 会立刻表现为拖不动）。 */
    get targetValue() {
      return this._pendingTarget === null
        ? this._value.target
        : this._pendingTarget;
    }
    get progress() {
      return (
        (this.value - this.valueRange[0]) /
        (this.valueRange[1] - this.valueRange[0])
      );
    }
    get pressProgress() {
      return this._press.value;
    }
    get scaleX() {
      return this._sx.value;
    }
    get scaleY() {
      return this._sy.value;
    }
    get velocity() {
      return this._vel.value;
    }
    get isAnimating() {
      return (
        this._pendingTarget !== null ||
        this._releasePending ||
        this._value.isAnimating ||
        this._vel.isAnimating ||
        this._press.isAnimating ||
        this._sx.isAnimating ||
        this._sy.isAnimating
      );
    }

    update(now) {
      // 拖动重定向：每帧只做一次，且在本帧推进弹簧之前完成 —— 这样每一帧都能
      // 吃满一个完整帧间隔的弹簧位移，不再出现「一帧动、一帧停」。
      if (this._pendingTarget !== null) this._applyPendingTarget(now);
      this._value.update(now);
      this._vel.update(now);
      this._press.update(now);
      this._sx.update(now);
      this._sy.update(now);
      // 原版 release()：awaitFrame + snapshotFlow 等 value 进入目标值
      // 2.5%*range 范围内，才把 pressProgress/scale 弹回 0 ——
      // 点击切换时 thumb 先保持「液态玻璃」膨胀，滑到位后再缩回去恢复。
      if (this._releasePending) {
        const span = this.valueRange[1] - this.valueRange[0];
        const far =
          this._value.value !== this._value.target &&
          Math.abs(this._value.value - this._value.target) >= span * 0.025;
        if (far) return;
        this._releasePending = false;
        this._press.animateTo(0, this.specs.press, undefined, now);
        this._sx.animateTo(
          this.initialScale,
          this.specs.scaleX,
          undefined,
          now,
        );
        this._sy.animateTo(
          this.initialScale,
          this.specs.scaleY,
          undefined,
          now,
        );
      }
    }

    press(now) {
      this._velocityTracker.length = 0;
      this._releasePending = false;
      this._press.animateTo(1, this.specs.press, undefined, now);
      this._sx.animateTo(this.pressedScale, this.specs.scaleX, undefined, now);
      this._sy.animateTo(this.pressedScale, this.specs.scaleY, undefined, now);
    }

    release(_now) {
      // 只登记「待缩回」，实际缩回在 update() 里等 value 靠近目标后执行
      this._releasePending = true;
    }

    /* 拖动中的值更新：只登记目标，真正的弹簧重定向放到下一帧的 update() 里。
     * 这样 pointermove 的高频（120~1000Hz）不会把弹簧反复「重置起点」，
     * 速度采样也变成每帧一次，scaleX/scaleY 的形变不再抖。 */
    updateValue(value, _now) {
      this._pendingTarget = Math.min(
        this.valueRange[1],
        Math.max(this.valueRange[0], value),
      );
    }

    _applyPendingTarget(now) {
      const target = this._pendingTarget;
      this._pendingTarget = null;
      this._value.retarget(target, undefined);
      this._trackVelocity(now); // 每帧一次；样本间隔 = 帧间隔
    }

    animateToValue(value, now) {
      this._pendingTarget = null;
      this.press(now);
      const target = Math.min(
        this.valueRange[1],
        Math.max(this.valueRange[0], value),
      );
      this._value.animateTo(target, this.specs.value, undefined, now);
      if (this.velocity !== 0)
        this._vel.animateTo(0, this.specs.velocity, undefined, now);
      this.release(now);
    }

    _trackVelocity(now) {
      this._velocityTracker.push({ t: now, v: this.value });
      while (
        this._velocityTracker.length > 2 &&
        now - this._velocityTracker[0].t > 100
      ) {
        this._velocityTracker.shift();
      }
      if (this._velocityTracker.length < 2) return;
      const a = this._velocityTracker[0],
        b = this._velocityTracker[this._velocityTracker.length - 1];
      const dt = (b.t - a.t) / 1000;
      if (dt <= 0) return;
      const span = this.valueRange[1] - this.valueRange[0];
      const targetV = (b.v - a.v) / dt / span;
      this._vel.animateTo(targetV, this.specs.velocity, undefined, now);
    }

    onDragStart(pos, now) {
      this.onDragStarted.call(this, pos);
      this.press(now);
    }

    onDragMove(size, dragAmount, now) {
      // 速度追踪已经挪到 update() 里（每帧一次），这里不再重复采样：
      // 之前 onDragMove 与 updateValue 各采一次，同一时刻两条样本 dt≈0，
      // 速度会算出尖峰，velocityStretch 让 thumb 忽胖忽瘦。
      this.onDrag.call(this, size, dragAmount, now);
    }

    onDragStop(now) {
      this.onDragStopped.call(this);
      this.release(now);
    }
  }

  /* ---------- 工具：tanh / lerp / clamp ---------- */
  const tanh = Math.tanh;
  function lerp(a, b, t) {
    return a + (b - a) * t;
  }
  function clamp(v, lo, hi) {
    return Math.min(hi, Math.max(lo, v));
  }

  /* 速度拉伸：照搬 scaleX /= 1-(v*0.75).coerceIn(-0.2,0.2), scaleY *= 1-(v*0.25)... */
  function velocityStretch(scaleX, scaleY, velocity, div) {
    const v = velocity / div;
    const sx = scaleX / (1 - clamp(v * 0.75, -0.2, 0.2));
    const sy = scaleY * (1 - clamp(v * 0.25, -0.2, 0.2));
    return [sx, sy];
  }

  /* ProgressConverter.Default: (1 - exp(-|p|)) * sign(p) */
  function progressConvert(p) {
    return (1 - Math.exp(-Math.abs(p))) * Math.sign(p);
  }

  /* EaseIn / EaseOut */
  function easeIn(t) {
    return t * t * t;
  }
  function easeOut(t) {
    return 1 - (1 - t) ** 3;
  }

  return {
    springConfig,
    SpringValue,
    DampedDragAnimation,
    tanh,
    lerp,
    clamp,
    velocityStretch,
    progressConvert,
    easeIn,
    easeOut,
  };
})();
