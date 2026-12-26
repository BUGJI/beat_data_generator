/* ============================================================================
 * glass-engine.js — WebGL2 液态玻璃渲染引擎
 * 复刻 Compose backdrop 的「捕获下层 -> 应用 effects -> 绘制表面」管线。
 *
 * 渲染流程（每帧）：
 *   1. 墙纸 -> wallpaperFBO  (ContentScale.Crop)
 *   2. wallpaperFBO -> sceneA  (复制)
 *   3. 对每个 glass 元素，按 z 序：
 *        sceneA 作为 uContent，viewport 限定元素矩形，渲染到 sceneB
 *        swap(sceneA, sceneB)   —— 后绘制的元素能折射到先绘制的元素
 *   4. sceneA -> 屏幕
 *
 * 元素默认行为对齐原版 drawBackdrop：
 *   highlight = Highlight.Default (白 0.5, Plus, 45°)
 *   shadow    = Shadow.Default    (24dp 半径, 偏移 (0,4dp), 黑 0.1)
 * 需要「无高光/无阴影」时显式写 highlight:{style:'none'} / shadow:null。
 * ========================================================================== */

window.GlassEngine = (() => {
  const S = window.__SHADERS__;

  /* 原版 drawBackdrop 的默认 Highlight / Shadow */
  const DEFAULT_HIGHLIGHT = {
    style: "default",
    color: [1, 1, 1, 0.5],
    angle: Math.PI / 4,
    falloff: 1,
    width: 0.5,
    blur: 0.25,
  };
  const DEFAULT_SHADOW = { color: [0, 0, 0, 0.1], radius: 24, offset: [0, 4] };

  /* 元素经过 transform（缩放绕中心 / 旋转 / 平移）后的屏幕包围盒，css px。
   * 与着色器 toScreen() 的模型一致：center + R*S*(p-center) + T。
   * 视口必须按这个包围盒开，否则平移/放大出去的形状会被 viewport 硬切。 */
  function transformedBounds(r, tr) {
    tr = tr || {};
    const tx = tr.tx || 0,
      ty = tr.ty || 0,
      rot = tr.rot || 0;
    const sx = tr.sx === undefined ? 1 : tr.sx;
    const sy = tr.sy === undefined ? 1 : tr.sy;
    const cx = r[0] + r[2] / 2,
      cy = r[1] + r[3] / 2;
    const hw = Math.abs((r[2] / 2) * sx),
      hh = Math.abs((r[3] / 2) * sy);
    const co = Math.cos(rot),
      si = Math.sin(rot);
    let x0 = Infinity,
      y0 = Infinity,
      x1 = -Infinity,
      y1 = -Infinity;
    const corners = [
      [-hw, -hh],
      [hw, -hh],
      [hw, hh],
      [-hw, hh],
    ];
    for (let i = 0; i < 4; i++) {
      const dx = corners[i][0],
        dy = corners[i][1];
      const px = cx + dx * co - dy * si + tx;
      const py = cy + dx * si + dy * co + ty;
      if (px < x0) x0 = px;
      if (px > x1) x1 = px;
      if (py < y0) y0 = py;
      if (py > y1) y1 = py;
    }
    return [x0, y0, x1, y1];
  }

  function compile(gl, type, src) {
    const sh = gl.createShader(type);
    gl.shaderSource(sh, src);
    gl.compileShader(sh);
    if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS)) {
      const err = gl.getShaderInfoLog(sh);
      console.error(
        "[GlassEngine] shader compile error:\n" +
          err +
          "\n---\n" +
          src
            .split("\n")
            .map((l, i) => `${i + 1}: ${l}`)
            .join("\n"),
      );
      gl.deleteShader(sh);
      return null;
    }
    return sh;
  }

  function makeProgram(gl, fragSrc) {
    const vs = compile(gl, gl.VERTEX_SHADER, S.VERT);
    const fs = compile(gl, gl.FRAGMENT_SHADER, fragSrc);
    if (!vs || !fs) return null;
    const p = gl.createProgram();
    gl.attachShader(p, vs);
    gl.attachShader(p, fs);
    gl.linkProgram(p);
    if (!gl.getProgramParameter(p, gl.LINK_STATUS)) {
      console.error(`[GlassEngine] link error: ${gl.getProgramInfoLog(p)}`);
      return null;
    }
    // 收集 uniform location
    const uniforms = {};
    const n = gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS);
    for (let i = 0; i < n; i++) {
      const info = gl.getActiveUniform(p, i);
      const name = info.name.replace(/\[0\]$/, "");
      uniforms[name] = gl.getUniformLocation(p, name);
    }
    return { program: p, u: uniforms };
  }

  function createFBO(gl, w, h) {
    const tex = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.texImage2D(
      gl.TEXTURE_2D,
      0,
      gl.RGBA,
      w,
      h,
      0,
      gl.RGBA,
      gl.UNSIGNED_BYTE,
      null,
    );
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    const fbo = gl.createFramebuffer();
    gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
    gl.framebufferTexture2D(
      gl.FRAMEBUFFER,
      gl.COLOR_ATTACHMENT0,
      gl.TEXTURE_2D,
      tex,
      0,
    );
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    return { fbo, tex, w, h };
  }

  /* ---------- ColorMatrix 工具（对应 ColorFilter.kt） ---------- */
  // Android ColorMatrix 是行主序 float[20]；GLSL mat4 是列主序。
  // 输入 rows（4x5，含 offset 列），返回 {mat: Float32Array(16) 列主序, bias: [r,g,b]}
  function colorMatrixFromRows(rows) {
    const m = new Float32Array(16);
    // rows[r][c], c=0..4 (4 是 offset/255)
    for (let r = 0; r < 4; r++) {
      for (let c = 0; c < 4; c++) {
        m[c * 4 + r] = rows[r * 5 + c]; // 转置
      }
    }
    return {
      mat: m,
      bias: [(rows[4] || 0) / 255, (rows[9] || 0) / 255, (rows[14] || 0) / 255],
    };
  }

  const IDENTITY_ROWS = [
    1, 0, 0, 0, 0, 0, 1, 0, 0, 0, 0, 0, 1, 0, 0, 0, 0, 0, 1, 0,
  ];
  const HIGHLIGHT_STYLE_MAP = { none: 0, plain: 1, default: 2, ambient: 3 };

  // colorControls(brightness, contrast, saturation) —— 照搬 ColorFilter.kt
  function colorControls(brightness, contrast, saturation) {
    const invSat = 1 - saturation;
    const r = 0.213 * invSat,
      g = 0.715 * invSat,
      b = 0.072 * invSat;
    const c = contrast;
    const t = (0.5 - c * 0.5 + brightness) * 255;
    const s = saturation;
    const cr = c * r,
      cg = c * g,
      cb = c * b,
      cs = c * s;
    return colorMatrixFromRows([
      cr + cs,
      cg,
      cb,
      0,
      t,
      cr,
      cg + cs,
      cb,
      0,
      t,
      cr,
      cg,
      cb + cs,
      0,
      t,
      0,
      0,
      0,
      1,
      0,
    ]);
  }

  function vibrancy() {
    return colorControls(0, 1, 1.5);
  }

  const IDENTITY_COLOR_MATRIX = colorMatrixFromRows(IDENTITY_ROWS);

  function hexToRgba(hex, alpha) {
    if (hex === undefined || hex === null)
      return [1, 1, 1, alpha === undefined ? 1 : alpha];
    if (Array.isArray(hex)) return hex; // 已经是 [r,g,b,a]
    if (typeof hex === "object") {
      // {color, alpha} 包装
      return hexToRgba(hex.color, hex.alpha);
    }
    const h = hex.replace("#", "");
    const v =
      h.length === 3
        ? h.split("").map((x) => parseInt(x + x, 16))
        : [
            parseInt(h.slice(0, 2), 16),
            parseInt(h.slice(2, 4), 16),
            parseInt(h.slice(4, 6), 16),
          ];
    return [
      v[0] / 255,
      v[1] / 255,
      v[2] / 255,
      alpha === undefined ? 1 : alpha,
    ];
  }

  class GlassEngine {
    constructor(canvas, opts) {
      this.canvas = canvas;
      opts = opts || {};
      /* 顶层叠加画布必须带 alpha（玻璃以外要透明），而且要用 premultiplied：
       * 我们的 FBO 就是「SRC_ALPHA 混合到全透明底」自然得到的预乘结果，声明成
       * 预乘之后浏览器合成的公式与缓冲内容一致，边缘不会发灰。
       * 底层画布整屏不透明，保持 alpha:false 省一次合成。 */
      const gl = canvas.getContext("webgl2", {
        alpha: opts.alpha === true,
        antialias: false,
        premultipliedAlpha: opts.premultipliedAlpha === true,
        // preserveDrawingBuffer 会强制驱动在每帧后保留一份后备缓冲（额外一次
        // 拷贝），而本项目没有任何 canvas.toDataURL 的用法（截图走浏览器合成），
        // 所以关掉它，少一层每帧开销。
        preserveDrawingBuffer: false,
      });
      if (!gl) throw new Error("WebGL2 not supported");
      this.gl = gl;

      this.programs = {
        wallpaper: makeProgram(gl, S.WALLPAPER_FRAG),
        blit: makeProgram(gl, S.BLIT_FRAG),
        glass: makeProgram(gl, S.GLASS_FRAG),
        touch: makeProgram(gl, S.TOUCH_FRAG),
        alphamask: makeProgram(gl, S.ALPHAMASK_FRAG),
        solid: makeProgram(gl, S.SOLID_FRAG),
        layer: makeProgram(gl, S.LAYER_FRAG),
      };
      this.layerTextures = new Map();

      this.vao = gl.createVertexArray();
      this.dpr = 1;
      this.w = 0;
      this.h = 0;
      this.wallpaperTex = null;
      this.wallpaperImage = null;
      this.sdfTex = null;
      this.wallpaperSize = [1080, 2340];

      this._emptyTex = this._makeWhiteTexture();
      this._lumCanvas = document.createElement("canvas");
      this._lumCanvas.width = 5;
      this._lumCanvas.height = 5;
    }

    dispose() {
      try {
        this.gl?.getExtension("WEBGL_lose_context")?.loseContext();
      } catch (_) {
        /* context may already be lost */
      }
    }

    _makeWhiteTexture() {
      const gl = this.gl;
      const tex = gl.createTexture();
      gl.bindTexture(gl.TEXTURE_2D, tex);
      gl.texImage2D(
        gl.TEXTURE_2D,
        0,
        gl.RGBA,
        1,
        1,
        0,
        gl.RGBA,
        gl.UNSIGNED_BYTE,
        new Uint8Array([255, 255, 255, 255]),
      );
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
      return tex;
    }

    resize(cssW, cssH, dpr) {
      const gl = this.gl;
      this.dpr = dpr;
      this.cssW = cssW;
      this.cssH = cssH;
      const w = Math.max(1, Math.round(cssW * dpr));
      const h = Math.max(1, Math.round(cssH * dpr));
      if (w === this.w && h === this.h) return;
      this.w = w;
      this.h = h;
      this.canvas.width = w;
      this.canvas.height = h;
      this.canvas.style.width = `${cssW}px`;
      this.canvas.style.height = `${cssH}px`;

      if (this.sceneA) {
        gl.deleteFramebuffer(this.sceneA.fbo);
        gl.deleteTexture(this.sceneA.tex);
      }
      if (this.sceneB) {
        gl.deleteFramebuffer(this.sceneB.fbo);
        gl.deleteTexture(this.sceneB.tex);
      }
      if (this.wallpaperFBO) {
        gl.deleteFramebuffer(this.wallpaperFBO.fbo);
        gl.deleteTexture(this.wallpaperFBO.tex);
      }
      if (this.thumbBackdropFBO) {
        gl.deleteFramebuffer(this.thumbBackdropFBO.fbo);
        gl.deleteTexture(this.thumbBackdropFBO.tex);
      }
      if (this.thumbBackdropB) {
        gl.deleteFramebuffer(this.thumbBackdropB.fbo);
        gl.deleteTexture(this.thumbBackdropB.tex);
      }
      this.sceneA = createFBO(gl, w, h);
      this.sceneB = createFBO(gl, w, h);
      this.wallpaperFBO = createFBO(gl, w, h);
      this.thumbBackdropFBO = createFBO(gl, w, h);
      this.thumbBackdropB = createFBO(gl, w, h);
    }

    loadWallpaper(dataUrl, onload) {
      const img = new Image();
      img.onload = () => {
        const gl = this.gl;
        if (this.wallpaperTex) gl.deleteTexture(this.wallpaperTex);
        this.wallpaperTex = gl.createTexture();
        gl.bindTexture(gl.TEXTURE_2D, this.wallpaperTex);
        gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
        gl.texImage2D(
          gl.TEXTURE_2D,
          0,
          gl.RGBA,
          gl.RGBA,
          gl.UNSIGNED_BYTE,
          img,
        );
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
        this.wallpaperSize = [img.naturalWidth, img.naturalHeight];
        this.wallpaperImage = img;
        this._wallpaperDirty = true;
        if (onload) onload();
      };
      img.src = dataUrl;
    }

    loadSdf(dataUrl, onload) {
      const img = new Image();
      img.onload = () => {
        const gl = this.gl;
        if (this.sdfTex) gl.deleteTexture(this.sdfTex);
        this.sdfTex = gl.createTexture();
        gl.bindTexture(gl.TEXTURE_2D, this.sdfTex);
        gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
        gl.texImage2D(
          gl.TEXTURE_2D,
          0,
          gl.RGBA,
          gl.RGBA,
          gl.UNSIGNED_BYTE,
          img,
        );
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
        this.sdfSize = [img.naturalWidth, img.naturalHeight];
        if (onload) onload();
      };
      img.src = dataUrl;
    }

    /* 采样某个屏幕矩形下方「墙纸」的平均亮度
     * 对应原版 AdaptiveLuminanceGlassContent：
     *   layer.toImageBitmap() -> scale(5,5) -> readPixels -> 平均亮度
     * rect: [x,y,w,h] CSS px（相对手机屏幕左上角） */
    sampleLuminance(rect) {
      const img = this.wallpaperImage;
      if (!img || !this.cssW) return 0.5;
      const iw = img.naturalWidth,
        ih = img.naturalHeight;
      if (!iw || !ih) return 0.5;
      const scale = Math.max(this.cssW / iw, this.cssH / ih);
      const offX = (this.cssW - iw * scale) / 2;
      const offY = (this.cssH - ih * scale) / 2;
      const sx = (rect[0] - offX) / scale;
      const sy = (rect[1] - offY) / scale;
      const sw = Math.max(1e-3, rect[2] / scale);
      const sh = Math.max(1e-3, rect[3] / scale);
      const c = this._lumCanvas;
      const g = c.getContext("2d", { willReadFrequently: true });
      g.clearRect(0, 0, 5, 5);
      try {
        g.drawImage(img, sx, sy, sw, sh, 0, 0, 5, 5);
      } catch (_) {
        return 0.5;
      }
      let data;
      try {
        data = g.getImageData(0, 0, 5, 5).data;
      } catch (_) {
        return 0.5;
      }
      let sum = 0;
      for (let i = 0; i < 25; i++) {
        sum +=
          (0.2126 * data[i * 4]) / 255 +
          (0.7152 * data[i * 4 + 1]) / 255 +
          (0.0722 * data[i * 4 + 2]) / 255;
      }
      return sum / 25;
    }

    /* 上传一个离屏 canvas 作为可采样纹理（Magnifier 的文字层） */
    setLayerTexture(name, source) {
      const gl = this.gl;
      let tex = this.layerTextures.get(name);
      if (!tex) {
        tex = gl.createTexture();
        this.layerTextures.set(name, tex);
      }
      gl.bindTexture(gl.TEXTURE_2D, tex);
      gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
      gl.texImage2D(
        gl.TEXTURE_2D,
        0,
        gl.RGBA,
        gl.RGBA,
        gl.UNSIGNED_BYTE,
        source,
      );
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    }

    /* Release a component's label texture when its DOM/component is removed.
     * Labels are keyed by a monotonically increasing uid, so leaving them in
     * the map would leak GPU memory for the lifetime of the engine as dialogs,
     * settings views and tab groups mount/unmount. */
    deleteLayerTexture(name) {
      const tex = this.layerTextures.get(name);
      if (!tex) return;
      this.layerTextures.delete(name);
      try {
        this.gl.deleteTexture(tex);
      } catch (_) {
        /* context may already be lost */
      }
    }

    _bindFBO(target) {
      const gl = this.gl;
      gl.bindFramebuffer(gl.FRAMEBUFFER, target ? target.fbo : null);
      gl.viewport(0, 0, this.w, this.h);
    }

    _drawFullscreen() {
      const gl = this.gl;
      gl.bindVertexArray(this.vao);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
    }

    _setTex(prog, name, tex, unit) {
      const gl = this.gl;
      gl.activeTexture(gl.TEXTURE0 + unit);
      gl.bindTexture(gl.TEXTURE_2D, tex);
      if (prog.u[name] !== undefined) gl.uniform1i(prog.u[name], unit);
    }

    /* 元素在 dpx 下的绘制视口（原点在左下角）。
     * pad 必须覆盖阴影的模糊范围，否则阴影会在 viewport 边缘被硬切，
     * 形成一圈「像被裁剪过」的直角边。原版 Shadow 默认 radius=24dp。 */
    _viewportFor(el, d) {
      const bb = transformedBounds(el.rect, el.transform);
      if (bb[2] - bb[0] <= 0 || bb[3] - bb[1] <= 0) return null;
      let padCss = el.pad || 0;
      if (el.type === "glass" && el.shadow !== null) {
        const sh = el.shadow === undefined ? DEFAULT_SHADOW : el.shadow;
        if (sh) {
          const sr = sh.radius === undefined ? 24 : sh.radius;
          padCss = Math.max(padCss, sr * 2 + 6);
        }
      }
      const pad = Math.ceil(padCss * d);
      const vx = Math.max(0, Math.floor(bb[0] * d) - pad);
      const vyTop = Math.max(0, Math.floor(bb[1] * d) - pad);
      const vx1 = Math.min(this.w, Math.ceil(bb[2] * d) + pad);
      const vy1 = Math.min(this.h, Math.ceil(bb[3] * d) + pad);
      const vw = vx1 - vx;
      const vh = vy1 - vyTop;
      if (vw <= 0 || vh <= 0) return null;
      return { vx: vx, vy: this.h - vyTop - vh, vw: vw, vh: vh };
    }

    /* 玻璃采样可能越出自身 viewport 的最大距离（CSS→设备像素）：
     * 折射 lens 位移 + 色散偏移 + 模糊核半径，外加少量安全余量。 */
    _sampleMargin(el, d) {
      const lens = el.lens || {};
      const tr = el.transform || {};
      const sx = tr.sx === undefined ? 1 : tr.sx;
      const sy = tr.sy === undefined ? 1 : tr.sy;
      const unit = lens.localUnits
        ? Math.sqrt(Math.max(Math.abs(sx * sy), 0.25))
        : 1;
      // 着色器里 toLocal 除去 uScale、toScreen 再乘回来，所以折射位移在屏幕
      // 坐标上还要乘一次缩放（按压缩放 1.5~1.6× 时最明显）。
      const scale = Math.max(Math.abs(sx), Math.abs(sy), 0.001);
      const chroma = lens.chroma === true ? 1 : lens.chroma || 0;
      const lensPx = Math.abs(lens.amount || 0) * unit * (1 + chroma) * scale;
      const blurPx = 2 * (el.blur || 0);
      return Math.ceil((lensPx + blurPx + 8) * d);
    }

    _expandViewport(vp, margin) {
      const x0 = Math.max(0, vp.vx - margin);
      const y0 = Math.max(0, vp.vy - margin);
      const x1 = Math.min(this.w, vp.vx + vp.vw + margin);
      const y1 = Math.min(this.h, vp.vy + vp.vh + margin);
      return { vx: x0, vy: y0, vw: x1 - x0, vh: y1 - y0 };
    }

    /* 把 sceneA 的指定区域复制到 sceneB 充当本元素的折射/背景快照。 */
    _copyRegionToSceneB(srcTex, region) {
      const gl = this.gl;
      const bp = this.programs.blit;
      gl.disable(gl.BLEND);
      gl.bindFramebuffer(gl.FRAMEBUFFER, this.sceneB.fbo);
      gl.viewport(region.vx, region.vy, region.vw, region.vh);
      gl.useProgram(bp.program);
      this._setTex(bp, "uTex", srcTex, 0);
      gl.uniform2f(bp.u.uScreen, this.w, this.h);
      this._drawFullscreen();
    }

    /* 把 el.backdropLayers 逐层合成到独立 FBO，返回折射源纹理。
     * 原版 Toggle 是 combinedBackdrop(backdrop, trackBackdrop ×0.75)。
     * 合成只需要覆盖元素 viewport + 采样外扩范围；之前整屏绘制对 40×24 的
     * thumb 也要跑 2~3 次全屏全屏 pass，是每帧最大的无效开销之一。 */
    _composeBackdrop(el, src, d) {
      const gl = this.gl;
      const bp = this.programs.blit;
      const FBOS = [this.thumbBackdropFBO, this.thumbBackdropB];
      const vp = this._viewportFor(el, d);
      if (!vp) return src.tex;
      let margin = this._sampleMargin(el, d);
      for (const lay of el.backdropLayers) {
        margin += this._sampleMargin(lay, d);
      }
      const clip = this._expandViewport(vp, margin);
      let cur = src;
      let idx = 0;
      const savedScene = this.sceneA;
      gl.disable(gl.BLEND);
      for (const lay of el.backdropLayers) {
        const dst = FBOS[idx++ % 2];
        this._bindFBO(dst);
        gl.viewport(clip.vx, clip.vy, clip.vw, clip.vh);
        gl.useProgram(bp.program);
        this._setTex(bp, "uTex", cur.tex, 0);
        gl.uniform2f(bp.u.uScreen, this.w, this.h);
        this._drawFullscreen();
        // 层读 cur 写 dst：_setCommon 的 uContent 走 this.sceneA
        this.sceneA = cur;
        this._bindFBO(dst);
        gl.viewport(clip.vx, clip.vy, clip.vw, clip.vh);
        if (lay.type === "glass") this._drawGlass(lay, d);
        else if (lay.type === "layer") this._drawLayer(lay, d);
        else if (lay.type === "solid") this._drawSolid(lay, d);
        cur = dst;
      }
      this.sceneA = savedScene;
      /* 合成期间必须关混合（逐层整屏覆盖），结束后立刻恢复 —— 调用方
       * _renderOverlay 的元素循环只在进入前设置过一次 BLEND，这里不还原的话
       * 后续 layer / glass 全部变成「关混合直写」：overlay 图层着色器输出的是
       * 非预乘 (tint.rgb, t.a)，t.a=0 的透明像素在 FBO 里留下 (1,1,1,0)，而
       * 菜单/顶层画布是 premultipliedAlpha 合成，浏览器把 RGB 直接加上去 →
       * 整块标签区域变成纯白方块（弹窗 BottomTabs 右半边「白块」的根因）。 */
      gl.enable(gl.BLEND);
      gl.blendFuncSeparate(
        gl.SRC_ALPHA,
        gl.ONE_MINUS_SRC_ALPHA,
        gl.ONE,
        gl.ONE_MINUS_SRC_ALPHA,
      );
      return cur.tex;
    }

    /* 叠加模式（顶层画布）：只输出玻璃本身，其余像素全透明。
     *
     * 干什么：
     *   1) 先把墙纸 + 面板/chrome/轨道底等非玻璃元素合成成「折射底」；
     *   2) 另一个缓冲清成透明，玻璃逐个画进去（读折射底、写透明缓冲，不会自反馈）；
     *   3) 交互高光要压在玻璃上，所以把已画好的玻璃当底再画一遍；
     *   4) 结果 -> 屏幕。
     *
     * 为什么必须这样做：底层画布的 sceneA 是不透明的，玻璃元素在形状之外会写
     * backdrop.a=1，于是每个元素都留下一个 viewport 大小的实心矩形。底层画布
     * 被 DOM 盖住看不见，但顶层一旦把它显出来，就变成「玻璃周围一圈黑框」。 */
    _renderOverlay(elements, d, baseTex) {
      const gl = this.gl;
      const bp = this.programs.blit;
      const savedA = this.sceneA;
      const savedB = this.sceneB;

      // 1) 折射底 -> sceneB（直接从墙纸 FBO 复制，不再先多拷一遍到 sceneA）
      this._bindFBO(this.sceneB);
      gl.disable(gl.BLEND);
      gl.useProgram(bp.program);
      this._setTex(bp, "uTex", baseTex || savedA.tex, 0);
      gl.uniform2f(bp.u.uScreen, this.w, this.h);
      this._drawFullscreen();
      gl.enable(gl.BLEND);
      /* 叠回不透明折射底：SOURCE 用直通 alpha，输出 alpha 用 ONE 累加，
       * 否则 dst.a 会变成 a² + (1-a) < 1，后续玻璃采到的 backdrop 半透明。 */
      gl.blendFuncSeparate(
        gl.SRC_ALPHA,
        gl.ONE_MINUS_SRC_ALPHA,
        gl.ONE,
        gl.ONE_MINUS_SRC_ALPHA,
      );
      for (const el of elements) {
        if (!el || el.skip) continue;
        if (el.type === "glass" || el.type === "touch") continue;
        const vp = this._viewportFor(el, d);
        if (!vp) continue;
        gl.bindFramebuffer(gl.FRAMEBUFFER, this.sceneB.fbo);
        gl.viewport(vp.vx, vp.vy, vp.vw, vp.vh);
        if (el.type === "solid") this._drawSolid(el, d);
        else if (el.type === "alphamask") this._drawAlphaMask(el, d);
      }

      const bg = this.sceneB; // 折射底
      let out = savedA; // 输出（清成透明）
      this.sceneA = bg; // 让 _setCommon 绑到折射底
      this._bindFBO(out);
      gl.disable(gl.BLEND);
      gl.clearColor(0, 0, 0, 0);
      gl.clear(gl.COLOR_BUFFER_BIT);
      gl.enable(gl.BLEND);
      /* 输出缓冲要成为「预乘 alpha」内容（画布声明 premultipliedAlpha:true）：
       *   rgb   = src.rgb * src.a + dst.rgb * (1 - src.a)   ← 预乘
       *   alpha = src.a   * 1     + dst.a   * (1 - src.a)   ← 正常累加
       * 若 alpha 也用 SRC_ALPHA，累加结果是 a²，半透明边缘会被浏览器当成
       * 更不透明而发亮 / 发硬。 */
      gl.blendFuncSeparate(
        gl.SRC_ALPHA,
        gl.ONE_MINUS_SRC_ALPHA,
        gl.ONE,
        gl.ONE_MINUS_SRC_ALPHA,
      );

      // 2) Solid 轨道 + 玻璃 + 内容贴图层，严格按 z 序输出到 out（与底层渲染顺序一致：
      //    track(solid) → container → 标签 layer → thumb）。layer / solid 走叠加模式：
      //    只画自身，不混入不透明 backdrop，因此不会把形状外的像素涂实。
      for (const el of elements) {
        if (!el || el.skip) continue;
        // 每个元素独立设置混合状态：_composeBackdrop 等子流程会临时改 GL 状态，
        // 不能依赖循环外的「一次性」设置。
        gl.enable(gl.BLEND);
        gl.blendFuncSeparate(
          gl.SRC_ALPHA,
          gl.ONE_MINUS_SRC_ALPHA,
          gl.ONE,
          gl.ONE_MINUS_SRC_ALPHA,
        );
        if (el.type === "solid") {
          /* 只画控件自己的轨道（Toggle / Slider 的 track / fill，z≥10）。
           * panelElements() 的面板/顶栏底色也是 solid，z 是 -10 / -9 —— 它们
           * 已经作为折射底进 sceneB，绝不能写进透明叠加层，否则顶层画布会被
           * 铺成整屏不透明深色，把顶栏菜单、图标和所有 DOM 文字盖暗。 */
          if ((el.z || 0) < 0) continue;
          const vp = this._viewportFor(el, d);
          if (!vp) continue;
          gl.bindFramebuffer(gl.FRAMEBUFFER, out.fbo);
          gl.viewport(vp.vx, vp.vy, vp.vw, vp.vh);
          this._drawSolid(el, d, true);
          continue;
        }
        if (el.type === "layer") {
          const vp = this._viewportFor(el, d);
          if (!vp) continue;
          gl.bindFramebuffer(gl.FRAMEBUFFER, out.fbo);
          gl.viewport(vp.vx, vp.vy, vp.vw, vp.vh);
          this._drawLayer(el, d, true);
          continue;
        }
        if (el.type !== "glass") continue;
        const vp = this._viewportFor(el, d);
        if (!vp) continue;
        if (el.backdrop && el.backdropLayers && this.thumbBackdropFBO) {
          /* 折射底必须和底层画布用同一份源。
           * Toggle thumb 的 backdrop 是 combinedBackdrop(backdrop, track×0.75)，
           * 源码里第一项【不含 track】—— 底层走的一定是纯壁纸。
           * 这里原先传 bg（已含 solid 轨道），track 就被画了两遍：真实轨道 +
           * 缩小副本叠在一起，绿色浓度翻倍、整颗球被填实，观感从「玻璃环」
           * 塌成「实心大胶囊」。顶层又盖在底层之上，所以最终看到的就是它。 */
          const bsrc = el.backdrop === "scene" ? bg : this.wallpaperFBO || bg;
          el._refrTex = this._composeBackdrop(el, bsrc, d);
        }
        gl.bindFramebuffer(gl.FRAMEBUFFER, out.fbo);
        gl.viewport(vp.vx, vp.vy, vp.vw, vp.vh);
        this._drawGlass(el, d, true);
      }

      // 3) 交互高光：以「已画好的玻璃」为底，写到另一个缓冲
      let touches = null;
      for (const el of elements) {
        if (el && !el.skip && el.type === "touch") {
          if (!touches) touches = [];
          touches.push(el);
        }
      }
      if (touches) {
        this._bindFBO(bg);
        gl.disable(gl.BLEND);
        gl.useProgram(bp.program);
        this._setTex(bp, "uTex", out.tex, 0);
        gl.uniform2f(bp.u.uScreen, this.w, this.h);
        this._drawFullscreen();
        this.sceneA = out;
        gl.enable(gl.BLEND);
        gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
        for (const el of touches) {
          const vp = this._viewportFor(el, d);
          if (!vp) continue;
          gl.bindFramebuffer(gl.FRAMEBUFFER, bg.fbo);
          gl.viewport(vp.vx, vp.vy, vp.vw, vp.vh);
          this._drawTouch(el, d, true);
        }
        const t = out;
        out = bg; // 结果在 bg
        void t;
      }

      // 4) -> 屏幕
      gl.disable(gl.BLEND);
      this._bindFBO(null);
      gl.useProgram(bp.program);
      this._setTex(bp, "uTex", out.tex, 0);
      gl.uniform2f(bp.u.uScreen, this.w, this.h);
      this._drawFullscreen();

      this.sceneA = savedA;
      this.sceneB = savedB;
    }

    /* 渲染一帧。element 结构见组件实现。
     * {type:'glass'|'touch'|'solid'|'alphamask'|'layer', rect:[x,y,w,h](css px), ...}
     */
    render(elements, options) {
      const gl = this.gl;
      const d = this.dpr;
      options = options || {};
      if (!this.wallpaperTex) return;
      this._thumbRefractTex = null;

      // 1. 墙纸 -> wallpaperFBO
      gl.disable(gl.BLEND);
      this._bindFBO(this.wallpaperFBO);
      const wp = this.programs.wallpaper;
      gl.useProgram(wp.program);
      this._setTex(wp, "uImage", this.wallpaperTex, 0);
      gl.uniform2f(wp.u.uScreen, this.w, this.h);
      gl.uniform2f(
        wp.u.uImageSize,
        options.wallpaperSize
          ? options.wallpaperSize[0]
          : this.wallpaperSize[0],
        options.wallpaperSize
          ? options.wallpaperSize[1]
          : this.wallpaperSize[1],
      );
      this._drawFullscreen();

      // 注：dim 遮罩不能在这里画 —— 此时读写都是 wallpaperFBO（自反馈，结果未定义），
      // 实测整帧等于没画。原版是 drawWithContent{ drawContent(); drawRect(dimColor) }，
      // 即「所有子节点画完后整屏压一层暗色」，所以放到第 4 步（元素全部合成之后）再叠。

      const bp = this.programs.blit;
      // 叠加模式（顶层画布）：用 wallpaperFBO 直接作为折射底，省掉一次整屏复制
      if (options.overlay) {
        this._renderOverlay(elements, d, this.wallpaperFBO.tex);
        return;
      }

      // 2. 复制到 sceneA
      this._bindFBO(this.sceneA);
      gl.useProgram(bp.program);
      this._setTex(bp, "uTex", this.wallpaperFBO.tex, 0);
      gl.uniform2f(bp.u.uScreen, this.w, this.h);
      this._drawFullscreen();

      // 3. 逐元素渲染
      for (const el of elements) {
        if (!el || el.skip) continue;

        // backdrop 独立重建：原版每个 drawBackdrop 捕获的是一份「屏幕内容的快照」。
        // 这里按层列表自己合成一份折射源，再让该元素的 lens 采样它。
        //   backdrop:'wallpaper' -> 以纯壁纸为底（BottomTabs thumb：不能折射到自己画的
        //     白玻璃，否则整块被乳白盖住）
        //   backdrop:'scene'     -> 以当前已合成内容 sceneA 为底（LiquidToggle thumb：
        //     原版是 combinedBackdrop(backdrop, trackBackdrop ×0.75)，底色就是屏幕，
        //     再叠一层缩放后的 track 色块）
        if (el.backdrop && el.backdropLayers && this.thumbBackdropFBO) {
          const src = el.backdrop === "scene" ? this.sceneA : this.wallpaperFBO;
          // 挂在元素上而不是实例字段：同一帧可能有多个 thumb（Toggle 页有两个开关），
          // 用实例字段会被后一个覆盖，前一个 thumb 就折射到别人的图层。
          el._refrTex = this._composeBackdrop(el, src, d);
        }

        // viewport 限制到元素矩形（gl.viewport 原点在左下角，需翻转 y）
        // 关键：padding 必须覆盖阴影的模糊范围，否则阴影会在 viewport 边缘被硬切，
        // 形成一圈「像被裁剪过」的黑框。带 transform 的元素视口必须覆盖变换后的包围盒。
        const vp = this._viewportFor(el, d);
        if (!vp) continue;

        // 不再每个元素都把整屏 sceneA 复制到 sceneB 再 ping-pong：
        // 只把该元素 viewport + 采样外扩范围复制到 sceneB 当作只读快照，
        // 元素直接原地画进 sceneA（着色器输出已经与 backdrop 混合，alpha=1 时
        // 等价于替换）。后续元素读到的 sceneA 仍包含前一个元素的结果，链式折射不变。
        const region = this._expandViewport(vp, this._sampleMargin(el, d));
        const targetScene = this.sceneA;
        this._copyRegionToSceneB(targetScene.tex, region);
        gl.bindFramebuffer(gl.FRAMEBUFFER, targetScene.fbo);
        gl.viewport(vp.vx, vp.vy, vp.vw, vp.vh);
        gl.enable(gl.BLEND);
        gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
        this.sceneA = this.sceneB; // 让 _setCommon / 玻璃采样读到快照
        try {
          if (el.type === "glass") this._drawGlass(el, d);
          else if (el.type === "touch") this._drawTouch(el, d);
          else if (el.type === "solid") this._drawSolid(el, d);
          else if (el.type === "alphamask") this._drawAlphaMask(el, d);
          else if (el.type === "layer") this._drawLayer(el, d);
        } finally {
          this.sceneA = targetScene;
        }
      }

      // 4. sceneA（+ 可选整屏 dim）-> 屏幕
      //   dim 走 sceneA->sceneB 的一次 ping-pong：直接读写同一张纹理是未定义行为。
      let out = this.sceneA;
      if (options.dim && options.dim.alpha > 0) {
        this._bindFBO(this.sceneB);
        gl.viewport(0, 0, this.w, this.h);
        const sp = this.programs.solid;
        gl.useProgram(sp.program);
        this._setTex(sp, "uContent", this.sceneA.tex, 0);
        gl.uniform2f(sp.u.uScreen, this.w, this.h);
        // rect 比屏幕大 2px：SOLID_FRAG 在 sd≈0 处只有 50% 覆盖，四边会漏亮
        gl.uniform4f(sp.u.uRect, -2, -2, this.w + 4, this.h + 4);
        // 颜色自带 alpha（dimColor = #29293A@0.23 / #121212@0.56），再乘上 dim.alpha
        const dc = options.dim.color;
        const da = (dc[3] === undefined ? 1 : dc[3]) * options.dim.alpha;
        gl.uniform4f(sp.u.uColor, dc[0], dc[1], dc[2], da);
        gl.uniform4f(sp.u.uRadii, 0, 0, 0, 0);
        this._drawFullscreen();
        out = this.sceneB;
      }
      gl.disable(gl.BLEND);
      this._bindFBO(null);
      gl.useProgram(bp.program);
      this._setTex(bp, "uTex", out.tex, 0);
      gl.uniform2f(bp.u.uScreen, this.w, this.h);
      this._drawFullscreen();
    }

    _setCommon(prog, el, d) {
      const gl = this.gl;
      gl.useProgram(prog.program);
      this._setTex(prog, "uContent", this.sceneA.tex, 0);
      if (prog.u.uResolution) gl.uniform2f(prog.u.uResolution, this.w, this.h);
      if (prog.u.uScreen) gl.uniform2f(prog.u.uScreen, this.w, this.h);
      const r = el.rect;
      if (prog.u.uRect)
        gl.uniform4f(prog.u.uRect, r[0] * d, r[1] * d, r[2] * d, r[3] * d);
    }

    _drawGlass(el, d, isOverlay) {
      const gl = this.gl;
      const p = this.programs.glass;
      this._setCommon(p, el, d);
      const u = p.u;

      // 叠加模式：形状外输出透明，alpha 只由形状覆盖度决定（见 GLASS_FRAG）
      if (u.uOverlay !== undefined) gl.uniform1i(u.uOverlay, isOverlay ? 1 : 0);

      // 原版每个 drawBackdrop 独立捕获同一个 backdrop（屏幕内容），彼此不是串联。
      // 这里默认用 sceneA（串联，后画的折射先画的）。需要独立折射源的元素
      // （BottomTabs / Toggle 的 thumb）在循环里已经算好 el._refrTex。
      if (u.uUseRefract !== undefined) {
        const own =
          el._refrTex ||
          (el.backdrop === "wallpaper" && !el.backdropLayers
            ? this.wallpaperFBO?.tex
            : null);
        gl.uniform1i(u.uUseRefract, own ? 1 : 0);
        this._setTex(p, "uRefract", own || this.sceneA.tex, 2);
      }

      // radii
      const rad = el.radii || [0, 0, 0, 0];
      gl.uniform4f(u.uRadii, rad[0] * d, rad[1] * d, rad[2] * d, rad[3] * d);

      const tr = el.transform || {};
      gl.uniform3f(
        u.uTransform,
        (tr.tx || 0) * d,
        (tr.ty || 0) * d,
        tr.rot || 0,
      );
      gl.uniform2f(
        u.uScale,
        tr.sx === undefined ? 1 : tr.sx,
        tr.sy === undefined ? 1 : tr.sy,
      );

      const lens = el.lens || {};
      // 镜头参数在 shader 里是「局部坐标」（toLocal 已经把屏幕点除以 uScale）。
      // 所以 height/amount 必须同样按缩放换算，否则按下放大 1.5 倍时它们
      // 相对形状只剩 1/1.5，折射强度被悄悄削掉三分之一 —— 就是 Toggle
      // 「折射率不够」的根因。
      // 只对显式声明 localUnits 的元素生效（BottomTabs 已调好的观感不动）。
      const sx = tr.sx === undefined ? 1 : tr.sx;
      const sy = tr.sy === undefined ? 1 : tr.sy;
      const lensUnit = lens.localUnits
        ? Math.sqrt(Math.max(Math.abs(sx * sy), 0.25))
        : 1;
      gl.uniform1f(u.uReflHeight, (lens.height || 0) * d * lensUnit);
      // 源码 Lens.kt：setFloatUniform("refractionAmount", -refractionAmount)。
      // 负号 = 边缘向【内】采样 = 内容被放大到边缘（凸透镜）。所有组件统一这个方向，
      // 之前给 Toggle/Slider 加的 outward 翻转是错的方向，已删除。
      gl.uniform1f(u.uReflAmount, -(lens.amount || 0) * d * lensUnit);
      gl.uniform1f(u.uDepthEffect, lens.depth ? 1 : 0);
      // chroma 允许数值：true = 1（原版 chromaticAberration=true），
      // 0.4 之类的中间值用于「偏移量被放大、需要压回色散」的场景。
      gl.uniform1f(u.uChroma, lens.chroma === true ? 1 : lens.chroma || 0);

      gl.uniform1f(u.uBlurRadius, (el.blur || 0) * d);
      const cm = el.colorMatrix || IDENTITY_COLOR_MATRIX;
      gl.uniformMatrix4fv(u.uColorMat, false, cm.mat);
      gl.uniform3f(u.uColorBias, cm.bias[0], cm.bias[1], cm.bias[2]);

      // SDF 纹理
      gl.uniform1i(u.uUseSdf, el.sdf ? 1 : 0);
      if (el.sdf) {
        this._setTex(p, "uSdfTex", this.sdfTex || this._emptyTex, 1);
        const sr = el.sdf.rect;
        gl.uniform4f(u.uSdfRect, sr[0] * d, sr[1] * d, sr[2] * d, sr[3] * d);
      } else {
        this._setTex(p, "uSdfTex", this._emptyTex, 1);
        gl.uniform4f(u.uSdfRect, 0, 0, 1, 1);
      }

      // surface（onDrawSurface）
      const surf = el.surface ? hexToRgba(el.surface.color, undefined) : null;
      const overlay = el.surface
        ? el.surface.alpha !== undefined
          ? el.surface.alpha
          : surf[3] === undefined
            ? 1
            : surf[3]
        : 0;
      if (surf)
        gl.uniform4f(u.uSurfaceColor, surf[0], surf[1], surf[2], overlay);
      else gl.uniform4f(u.uSurfaceColor, 0, 0, 0, 0);
      gl.uniform1i(u.uSurfaceHue, el.surface?.hue ? 1 : 0);

      // ColorFilter.tint
      if (el.tint) {
        const tc = hexToRgba(el.tint.color || el.tint, 1);
        gl.uniform3f(u.uTintColor, tc[0], tc[1], tc[2]);
        gl.uniform1i(u.uTintEnable, 1);
      } else {
        gl.uniform3f(u.uTintColor, 1, 1, 1);
        gl.uniform1i(u.uTintEnable, 0);
      }

      // 高光：默认 Highlight.Default
      const hi =
        el.highlight === undefined ? DEFAULT_HIGHLIGHT : el.highlight || null;
      gl.uniform1i(
        u.uHighlightStyle,
        hi
          ? HIGHLIGHT_STYLE_MAP[hi.style] === undefined
            ? 2
            : HIGHLIGHT_STYLE_MAP[hi.style]
          : 0,
      );
      if (hi) {
        // 原版 shader 侧颜色 alpha 恒为 1（setColorUniform("color", color.copy(alpha=1f))），
        // paint 自己的 alpha 才是 style.color 的 alpha —— 二者相乘后再预乘，所以：
        //   Plain   = 0.38
        //   Default = 0.5 * 0.5 = 0.25
        //   Ambient = 0.38 * 0.38 = 0.1444
        const styleAlpha =
          hi.style === "plain" ? 0.38 : hi.style === "ambient" ? 0.38 : 0.5;
        const ha = hi.alpha === undefined ? 1 : hi.alpha;
        gl.uniform4f(u.uHighlightColor, 1, 1, 1, 1);
        gl.uniform1f(u.uHiAlpha, styleAlpha * styleAlpha * ha);
        gl.uniform1f(
          u.uHiAngle,
          hi.angle === undefined ? Math.PI / 4 : hi.angle,
        );
        gl.uniform1f(u.uHiFalloff, hi.falloff === undefined ? 1 : hi.falloff);
        // 原版：strokeWidth = ceil(width.toPx()) * 2，被裁到内侧 -> 可见宽度 = ceil(width)
        const wpx = (hi.width === undefined ? 0.5 : hi.width) * d;
        gl.uniform1f(u.uHiHalfWidth, Math.max(1, Math.ceil(wpx)));
        const blur =
          (hi.blur === undefined
            ? (hi.width === undefined ? 0.5 : hi.width) / 2
            : hi.blur) * d;
        gl.uniform1f(u.uHiBlur, Math.max(0, blur));
      } else {
        gl.uniform4f(u.uHighlightColor, 1, 1, 1, 1);
        gl.uniform1f(u.uHiAlpha, 0);
        gl.uniform1f(u.uHiHalfWidth, 0);
        gl.uniform1f(u.uHiBlur, 0);
      }

      // 内层折射光环（bezel rim）：未声明 rim 的元素保持 0（旧观感不变）
      if (u.uRimShine !== undefined) {
        const rim = el.rim || null;
        gl.uniform1f(
          u.uRimShine,
          rim ? (rim.shine === undefined ? 0.27 : rim.shine) : 0,
        );
        gl.uniform1f(u.uRimWidth, (rim?.width ? rim.width : 1.6) * d);
      }

      // 外阴影：默认 Shadow.Default
      const sh = el.shadow === undefined ? DEFAULT_SHADOW : el.shadow || null;
      if (sh) {
        const sc = hexToRgba(
          sh.color === undefined ? [0, 0, 0, 0.1] : sh.color,
          0.1,
        );
        const sAlpha = sc[3] * (sh.alpha === undefined ? 1 : sh.alpha);
        gl.uniform4f(u.uShadowColor, sc[0], sc[1], sc[2], sAlpha);
        gl.uniform1f(
          u.uShadowRadius,
          (sh.radius === undefined ? 24 : sh.radius) * d,
        );
        const off = sh.offset || [
          0,
          (sh.radius === undefined ? 24 : sh.radius) / 6,
        ];
        gl.uniform2f(u.uShadowOffset, off[0] * d, off[1] * d);
      } else {
        gl.uniform4f(u.uShadowColor, 0, 0, 0, 0);
        gl.uniform1f(u.uShadowRadius, 0);
        gl.uniform2f(u.uShadowOffset, 0, 0);
      }

      // 内阴影
      const ish = el.innerShadow || null;
      if (ish) {
        const isc = hexToRgba(
          ish.color === undefined ? [0, 0, 0, 0.15] : ish.color,
          0.15,
        );
        gl.uniform4f(u.uInnerShadowColor, isc[0], isc[1], isc[2], isc[3]);
        const ir = (ish.radius === undefined ? 24 : ish.radius) * d;
        gl.uniform1f(u.uInnerShadowRadius, ir);
        const ioff = ish.offset || [
          0,
          ish.radius === undefined ? 24 : ish.radius,
        ];
        gl.uniform2f(u.uInnerShadowOffset, ioff[0] * d, ioff[1] * d);
      } else {
        gl.uniform4f(u.uInnerShadowColor, 0, 0, 0, 0);
        gl.uniform1f(u.uInnerShadowRadius, 0);
        gl.uniform2f(u.uInnerShadowOffset, 0, 0);
      }

      gl.uniform1f(u.uAlpha, el.alpha === undefined ? 1 : el.alpha);
      gl.uniform1i(u.uPassthrough, 0);

      const mag = el.magnify || {};
      const er = el.rect;
      gl.uniform1f(u.uMagnify, mag.scale || 1);
      gl.uniform2f(
        u.uMagnifyOrigin,
        (mag.origin ? mag.origin[0] : er[0] + er[2] / 2) * d,
        (mag.origin ? mag.origin[1] : er[1] + er[3] / 2) * d,
      );
      gl.uniform1f(u.uMagnifyOffsetY, (mag.offsetY || 0) * d);

      this._drawFullscreen();
    }

    _drawTouch(el, d, isOverlay) {
      const gl = this.gl;
      const p = this.programs.touch;
      this._setCommon(p, el, d);
      const u = p.u;
      if (u.uOverlay !== undefined) gl.uniform1i(u.uOverlay, isOverlay ? 1 : 0);
      const rad = el.radii || [999, 999, 999, 999];
      gl.uniform4f(u.uRadii, rad[0] * d, rad[1] * d, rad[2] * d, rad[3] * d);
      gl.uniform2f(u.uTouchPos, el.touchPos[0] * d, el.touchPos[1] * d);
      gl.uniform1f(u.uRadius, el.touchRadius * d);
      gl.uniform1f(u.uProgress, el.progress);
      gl.uniform1f(
        u.uBaseAlpha,
        el.baseAlpha === undefined ? 0.08 : el.baseAlpha,
      );
      gl.uniform1f(
        u.uGlowAlpha,
        el.glowAlpha === undefined ? 0.15 : el.glowAlpha,
      );
      this._drawFullscreen();
    }

    _drawSolid(el, d, isOverlay) {
      const gl = this.gl;
      const p = this.programs.solid;
      this._setCommon(p, el, d);
      const u = p.u;
      if (u.uOverlay !== undefined) gl.uniform1i(u.uOverlay, isOverlay ? 1 : 0);
      const rad = el.radii || [0, 0, 0, 0];
      gl.uniform4f(u.uRadii, rad[0] * d, rad[1] * d, rad[2] * d, rad[3] * d);
      const c = el.color;
      gl.uniform4f(u.uColor, c[0], c[1], c[2], c[3] === undefined ? 1 : c[3]);
      this._drawFullscreen();
    }

    _drawLayer(el, d, isOverlay) {
      const gl = this.gl;
      const p = this.programs.layer;
      this._setCommon(p, el, d);
      const u = p.u;
      if (u.uOverlay !== undefined) gl.uniform1i(u.uOverlay, isOverlay ? 1 : 0);
      const tex = this.layerTextures.get(el.texture);
      this._setTex(p, "uTex", tex || this._emptyTex, 1);
      // ColorFilter.tint：RGB 替换成常量色，alpha 保留（Compose ColorFilter.tint 语义）
      if (el.tint) {
        const tc = hexToRgba(el.tint, 1);
        gl.uniform3f(u.uTint, tc[0], tc[1], tc[2]);
        gl.uniform1i(u.uTintEnable, 1);
      } else {
        gl.uniform3f(u.uTint, 1, 1, 1);
        gl.uniform1i(u.uTintEnable, 0);
      }
      // 裁剪矩形（css px）：只在这个矩形内绘制纹理
      if (el.clip) {
        const c = el.clip;
        gl.uniform4f(u.uClip, c[0] * d, c[1] * d, c[2] * d, c[3] * d);
        gl.uniform1i(u.uUseClip, 1);
      } else {
        gl.uniform4f(u.uClip, 0, 0, 0, 0);
        gl.uniform1i(u.uUseClip, 0);
      }
      this._drawFullscreen();
    }

    _drawAlphaMask(el, d) {
      const gl = this.gl;
      const p = this.programs.alphamask;
      this._setCommon(p, el, d);
      const u = p.u;
      const t = el.tint || [1, 1, 1, 1];
      gl.uniform4f(u.uTint, t[0], t[1], t[2], t[3]);
      gl.uniform1f(
        u.uTintIntensity,
        el.tintIntensity === undefined ? 0.8 : el.tintIntensity,
      );
      gl.uniform1f(u.uBlurRadius, (el.blur === undefined ? 4 : el.blur) * d);
      this._drawFullscreen();
    }
  }

  return {
    GlassEngine,
    colorControls,
    vibrancy,
    colorMatrixFromRows,
    IDENTITY_ROWS,
    hexToRgba,
    DEFAULT_HIGHLIGHT,
    DEFAULT_SHADOW,
  };
})();
