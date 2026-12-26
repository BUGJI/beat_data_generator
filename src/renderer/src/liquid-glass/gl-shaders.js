/* ============================================================================
 * gl-shaders.js — 逐行移植 Kyant Backdrop 的 AGSL 运行时着色器到 GLSL ES 3.0
 * 原文件: backdrop/src/commonMain/kotlin/com/kyant/backdrop/internal/Shaders.kt
 *
 * 坐标约定：左上原点、设备像素(dpx)。用 gl_FragCoord 取屏幕坐标，
 * 配合 gl.viewport 只渲染元素矩形，避免色散的 259 次采样铺满全屏。
 * ========================================================================== */

window.__SHADERS__ = (() => {
  const VERT = `#version 300 es
  precision highp float;
  void main() {
    vec2 p = vec2((gl_VertexID << 1) & 2, gl_VertexID & 2);
    gl_Position = vec4(p * 2.0 - 1.0, 0.0, 1.0);
  }`;

  /* 墙纸按 ContentScale.Crop 画进全屏 FBO
   * 注意：uImage 以 UNPACK_FLIP_Y_WEBGL=false 上传，纹理 v=0 即图片顶行；
   * 这里不能再翻一次，否则整幅场景会上下颠倒。 */
  const WALLPAPER_FRAG = `#version 300 es
  precision highp float;
  out vec4 outColor;
  uniform sampler2D uImage;
  uniform vec2 uScreen;     // dpx
  uniform vec2 uImageSize;
  void main() {
    vec2 px = vec2(gl_FragCoord.x, uScreen.y - gl_FragCoord.y);
    float scale = max(uScreen.x / uImageSize.x, uScreen.y / uImageSize.y);
    vec2 disp = uImageSize * scale;
    vec2 off = (uScreen - disp) * 0.5;
    vec2 uv = (px - off) / disp;
    outColor = texture(uImage, clamp(uv, 0.0, 1.0));
  }`;

  const BLIT_FRAG = `#version 300 es
  precision highp float;
  out vec4 outColor;
  uniform sampler2D uTex;
  uniform vec2 uScreen;
  void main() {
    vec2 uv = vec2(gl_FragCoord.x / uScreen.x, gl_FragCoord.y / uScreen.y);
    outColor = texture(uTex, uv);
  }`;

  /* SDF 公共函数：照搬 RoundedRectSDF */
  const SDF_COMMON = `
  float radiusAt(vec2 c, vec4 radii) {
    if (c.x >= 0.0) { if (c.y <= 0.0) return radii.y; else return radii.z; }
    else            { if (c.y <= 0.0) return radii.x; else return radii.w; }
  }
  float sdRoundedRect(vec2 coord, vec2 halfSize, float radius) {
    vec2 cornerCoord = abs(coord) - (halfSize - vec2(radius));
    float outside = length(max(cornerCoord, 0.0)) - radius;
    float inside  = min(max(cornerCoord.x, cornerCoord.y), 0.0);
    return outside + inside;
  }
  vec2 gradSdRoundedRect(vec2 coord, vec2 halfSize, float radius) {
    vec2 cornerCoord = abs(coord) - (halfSize - vec2(radius));
    if (cornerCoord.x >= 0.0 || cornerCoord.y >= 0.0) {
      return sign(coord) * normalize(max(cornerCoord, vec2(0.0)) + vec2(1e-6));
    } else {
      float gradX = step(cornerCoord.y, cornerCoord.x);
      return sign(coord) * vec2(gradX, 1.0 - gradX);
    }
  }
  float circleMap(float x) { return 1.0 - sqrt(max(0.0, 1.0 - x * x)); }
  vec4 rawContent(sampler2D tex, vec2 px, vec2 res) {
    return texture(tex, clamp(vec2(px.x / res.x, 1.0 - px.y / res.y), 0.0, 1.0));
  }
  /* 亮度/HSL 工具：用于 Hue 混合与 ColorFilter.tint */
  const vec3 LUMA = vec3(0.2126, 0.7152, 0.0722);
  float lumaOf(vec3 c) { return dot(c, LUMA); }
  vec3 rgb2hsl(vec3 c) {
    float mx = max(c.r, max(c.g, c.b));
    float mn = min(c.r, min(c.g, c.b));
    float l = (mx + mn) * 0.5;
    float h = 0.0, s = 0.0;
    float d = mx - mn;
    if (d > 1e-6) {
      s = l > 0.5 ? d / max(2.0 - mx - mn, 1e-6) : d / max(mx + mn, 1e-6);
      if (mx == c.r)      h = (c.g - c.b) / d + (c.g < c.b ? 6.0 : 0.0);
      else if (mx == c.g) h = (c.b - c.r) / d + 2.0;
      else                h = (c.r - c.g) / d + 4.0;
      h /= 6.0;
    }
    return vec3(h, s, l);
  }
  float hue2rgb(float p, float q, float t) {
    if (t < 0.0) t += 1.0;
    if (t > 1.0) t -= 1.0;
    if (t < 1.0 / 6.0) return p + (q - p) * 6.0 * t;
    if (t < 0.5) return q;
    if (t < 2.0 / 3.0) return p + (q - p) * (2.0 / 3.0 - t) * 6.0;
    return p;
  }
  vec3 hsl2rgb(vec3 hsl) {
    if (hsl.y <= 1e-6) return vec3(hsl.z);
    float q = hsl.z < 0.5 ? hsl.z * (1.0 + hsl.y) : hsl.z + hsl.y - hsl.z * hsl.y;
    float p = 2.0 * hsl.z - q;
    return vec3(hue2rgb(p, q, hsl.x + 1.0 / 3.0),
                hue2rgb(p, q, hsl.x),
                hue2rgb(p, q, hsl.x - 1.0 / 3.0));
  }
  /* Compose BlendMode.Hue: setLum(setSat(src, sat(dst)), lum(dst)) */
  vec3 hueBlend(vec3 dst, vec3 src) {
    float lumDst = lumaOf(dst);
    float mx = max(dst.r, max(dst.g, dst.b));
    float mn = min(dst.r, min(dst.g, dst.b));
    float satDst = (mx <= 1e-5) ? 0.0 : (mx - mn) / mx;
    vec3 hsl = rgb2hsl(src);
    hsl.y = satDst;
    vec3 c = hsl2rgb(hsl);
    float lumC = lumaOf(c);
    if (lumC > 1e-5) c *= lumDst / lumC;
    return clamp(c, 0.0, 1.0);
  }
  /* ColorFilter.tint（androidx.compose.ui.graphics.ColorFilter.tint）
     矩阵是 [0 0 0 0 R; 0 0 0 0 G; 0 0 0 0 B; 0 0 0 1 0]
     => RGB 被替换成 tint 常量色，alpha 原样保留。
     这正是 BottomTabs 隐藏标签层能把黑色图标/文字染成 accent 蓝的原理。 */
  vec3 tintConst(vec4 c, vec3 tint) {
    return vec3(tint);
  }
  `;

  /* 玻璃主着色器 —— 合并 AGSL 的 lens / dispersion / blur / colorControls /
   * highlight / shadow / innerShadow / surface
   *
   * 与原版的对应关系：
   *   Highlight.kt   -> 描边(strokeWidth=ceil(width)*2) + blur + clipOutline(内侧) + 混合模式
   *   Shadow.kt      -> blur 描边 + BlendMode.Clear 挖空 -> 形状外的柔和暗晕(带偏移)
   *   InnerShadow.kt -> clip 形状 + 描边 + 偏移后 Clear -> 形状内单侧暗影
   *   onDrawSurface  -> 形状内绘制的 surface(可带 Hue 混合 / alpha 叠加)
   */
  const GLASS_FRAG = `#version 300 es
  precision highp float;
  out vec4 outColor;

  uniform sampler2D uContent;      // 已捕获的全屏 backdrop（透传/阴影基底用）
  uniform sampler2D uRefract;      // 折射源（可与 uContent 不同：BottomTabs thumb 用纯壁纸）
  uniform int   uUseRefract;       // 1 = 折射采样走 uRefract
  uniform vec2  uResolution;       // dpx
  uniform vec4  uRect;             // x, y, w, h (dpx, 左上原点)
  uniform vec4  uRadii;            // TL, TR, BR, BL (dpx)
  uniform vec3  uTransform;        // tx, ty, rotation(rad)
  uniform vec2  uScale;            // scaleX, scaleY

  uniform float uReflHeight;
  uniform float uReflAmount;       // 已含负号语义
  uniform float uDepthEffect;
  uniform float uChroma;

  uniform float uBlurRadius;
  uniform mat4  uColorMat;         // 已转置为列主序
  uniform vec3  uColorBias;

  uniform int   uUseSdf;
  uniform sampler2D uSdfTex;
  uniform vec4  uSdfRect;
  uniform vec4  uSurfaceColor;     // rgb + 叠加 alpha
  uniform int   uSurfaceHue;       // 1 = 先做 Hue 混合
  uniform vec3  uTintColor;        // ColorFilter.tint
  uniform int   uTintEnable;

  uniform int   uHighlightStyle;   // 0 none,1 Plain,2 Default,3 Ambient
  uniform vec4  uHighlightColor;   // rgb（shader 侧颜色，alpha 恒为 1）
  uniform float uHiAlpha;          // 有效强度：paint.alpha * style.alpha（含预乘折算）
  uniform float uHiAngle;
  uniform float uHiFalloff;
  uniform float uHiHalfWidth;      // 可见亮线宽度 = ceil(width*dpr)
  uniform float uHiBlur;           // 高光模糊半径(dpx)

  /* 内层折射光环（bezel rim）：对照 Glisse --lg-rim 的 SDF 折射亮边。
   * uRimShine = 强度（0 关闭），uRimWidth = 亮线宽度(dpx)。 */
  uniform float uRimShine;
  uniform float uRimWidth;

  uniform vec4  uShadowColor;
  uniform float uShadowRadius;
  uniform vec2  uShadowOffset;
  uniform vec4  uInnerShadowColor;
  uniform float uInnerShadowRadius;
  uniform vec2  uInnerShadowOffset;

  uniform float uAlpha;
  uniform int   uPassthrough;      // 1 = 整块直接透传
  /* 1 = 叠加模式（顶层画布用）：形状以外输出透明，alpha 由形状覆盖度决定。
   *   底层画布的 sceneA 是不透明的（墙纸+面板），形状外写 backdrop.a=1 没问题；
   *   但顶层画布必须让「玻璃以外」完全透明，否则每个元素的 viewport 矩形都会
   *   被涂成一块近似底色的方块 —— 用户看到的就是「玻璃周围一个黑框」。 */
  uniform int   uOverlay;

  // 放大镜：对采样坐标做 withTransform(scale, translate) 逆变换
  uniform float uMagnify;          // 1.0 = 关闭
  uniform vec2  uMagnifyOrigin;    // 透镜中心(dpx)
  uniform float uMagnifyOffsetY;   // 透镜中心到光标的垂直距离(dpx)

  ${SDF_COMMON}

  vec2 toLocal(vec2 screenPx, out vec2 localOut) {
    // 必须减去 uTransform.xy：toScreen() 里含平移，逆变换不含时形状会停在
    // 未平移的位置，而折射采样却跟着平移 —— 表现为「拖动时内容动了、玻璃不动」。
    vec2 c = (screenPx - (uRect.xy + uTransform.xy)) - uRect.zw * 0.5;
    c /= max(uScale, vec2(0.001));
    float a = -uTransform.z, s = sin(a), co = cos(a);
    c = vec2(c.x * co - c.y * s, c.x * s + c.y * co);
    localOut = c;
    return c;
  }
  vec2 toScreen(vec2 c) {
    float a = uTransform.z, s = sin(a), co = cos(a);
    vec2 p = vec2(c.x * co - c.y * s, c.x * s + c.y * co);
    p *= uScale;
    return p + uRect.zw * 0.5 + uRect.xy + uTransform.xy;
  }

  // 原版 withTransform { scale(1.5f); translate(top = -80dp) } 的逆变换：
  //   屏幕点 s 对应采样点 p = 中心 + (s - 中心)/scale + (0, +offsetY)
  // 光标位于透镜正下方 offsetY 处 -> 透镜中心显示的正是光标处的画面。
  vec2 warpedPx(vec2 px) {
    if (uMagnify <= 1.0) return px;
    vec2 q = uMagnifyOrigin + (px - uMagnifyOrigin) / uMagnify;
    q.y += uMagnifyOffsetY;
    return q;
  }
  vec4 sampleContent(vec2 px) {
    vec4 c;
    if (uUseRefract == 1) c = rawContent(uRefract, warpedPx(px), uResolution);
    else c = rawContent(uContent, warpedPx(px), uResolution);
    vec4 m = uColorMat * c;
    m.rgb += uColorBias;
    return vec4(m.rgb, c.a);
  }
  vec4 blurredContent(vec2 px) {
    if (uBlurRadius <= 0.5) return sampleContent(px);
    float r = uBlurRadius;
    vec4 sum = sampleContent(px) * 0.227027;
    float w[4]; float off[4];
    w[0]=0.1945946; w[1]=0.1216216; w[2]=0.054054; w[3]=0.016216;
    off[0]=1.0; off[1]=2.0; off[2]=3.0; off[3]=4.0;
    for (int i = 0; i < 4; i++) {
      vec2 dx = vec2(r * off[i] * 0.5, 0.0);
      vec2 dy = vec2(0.0, r * off[i] * 0.5);
      sum += (sampleContent(px + dx) + sampleContent(px - dx)) * w[i];
      sum += (sampleContent(px + dy) + sampleContent(px - dy)) * w[i];
    }
    return sum;
  }

  void main() {
    vec2 px = vec2(gl_FragCoord.x, uResolution.y - gl_FragCoord.y);
    vec4 backdrop = rawContent(uContent, px, uResolution);
    if (uPassthrough == 1) { outColor = backdrop; return; }

    vec2 local;
    toLocal(px, local);

    // ---------- SDF 纹理分支 ----------
    if (uUseSdf == 1) {
      vec2 sUv = (px - uSdfRect.xy) / uSdfRect.zw;
      if (sUv.x < 0.0 || sUv.y < 0.0 || sUv.x > 1.0 || sUv.y > 1.0) { outColor = backdrop; return; }
      vec4 v = texture(uSdfTex, sUv);
      float sd = v.r * 2.0 - 1.0;
      v.a = smoothstep(0.5, 1.0, v.a);
      if (v.a <= 0.0) { outColor = backdrop; return; }
      if (v.a < 1.0) sd = 0.0;
      vec2 normal = normalize(v.gb * 2.0 - 1.0 + vec2(1e-6));
      float intensity = circleMap(1.0 - min(1.0, -sd * 1.5));
      vec2 refr = px - intensity * uReflAmount * normal;
      vec4 color = blurredContent(refr) * v.a;
      vec2 lightDir = vec2(cos(0.785398), sin(0.785398));
      float bevel = clamp(dot(normal, lightDir), 0.0, 1.0);
      color.rgb *= 1.0 + 0.5 * intensity * bevel;
      bevel = clamp(dot(normal, -lightDir), 0.0, 1.0);
      color.rgb *= 1.0 + 0.5 * bevel * min(1.0, smoothstep(1.0, 0.0, abs(intensity - 0.25) * 6.0));
      outColor = vec4(color.rgb, color.a);
      return;
    }

    vec2 halfSize = uRect.zw * 0.5;
    float radius = radiusAt(local, uRadii);
    float sd = sdRoundedRect(local, halfSize, radius);

    // ---------- 外阴影（Shadow.kt：blur 描边 + Clear 挖空 -> 形状外的柔和暗晕）
    vec3 baseRgb = backdrop.rgb;
    float shA = 0.0;
    if (uShadowColor.a > 0.0 && uShadowRadius > 0.0) {
      // Shadow.kt：drawOutline(blur paint) 之后用 Clear 挖掉「原形状」，
      // 所以 blur 后的形状必须画在 offset 处的副本上。
      // offset = DpOffset(0, radius/6) 是向下（Compose y 向下），
      // 之前把 offset 加到了采样点上、挖空用了偏移后的形状 —— 结果
      // 阴影只留在形状【上方】一条，看起来像两个按钮错位叠着。
      vec2 shLocal;
      toLocal(px - uShadowOffset, shLocal);
      float sdShadow = sdRoundedRect(shLocal, halfSize, radius);
      float blurShape = 1.0 - smoothstep(-uShadowRadius, uShadowRadius * 2.0, sdShadow);
      float hardShape = 1.0 - smoothstep(-0.5, 0.5, sd);
      float mask = max(0.0, blurShape - hardShape);
      baseRgb = mix(baseRgb, uShadowColor.rgb, mask * uShadowColor.a);
      shA = mask * uShadowColor.a;
    }

    if (sd > 1.0) {
      // 叠加模式：形状外只保留阴影本身（阴影色 + 阴影 alpha），其余全透明
      if (uOverlay == 1) { outColor = vec4(uShadowColor.rgb, shA); return; }
      outColor = vec4(baseRgb, backdrop.a);
      return;
    }

    float gradRadius = min(radius * 1.5, min(halfSize.x, halfSize.y));
    vec2 grad = gradSdRoundedRect(local, halfSize, gradRadius);

    // 原版保护：if (-sd >= refractionHeight) return content.eval(coord);
    // 即内部深处 (离边缘超过 refractionHeight) 完全不折射 —— 只有边缘一圈
    // 产生透镜扭曲。漏掉这句会让 circleMap 输入越界返回 1，整块被平移采样 = 糊。
    float d = 0.0;
    vec2 refrLocal = local;
    if (uReflHeight > 0.0 && abs(uReflAmount) > 0.0 && (-sd) < uReflHeight) {
      float sdClamped = min(sd, 0.0);
      d = circleMap(1.0 - (-sdClamped / uReflHeight)) * uReflAmount;
      vec2 nd = normalize(grad + uDepthEffect * normalize(local + vec2(1e-6)));
      refrLocal = local + d * nd;
    }

    vec4 color;
    if (uChroma > 0.01 && abs(d) > 0.01) {
      float dispIntensity = uChroma * ((local.x * local.y) / max(halfSize.x * halfSize.y, 1.0));
      vec2 disp = d * grad * dispIntensity;
      vec4 acc = vec4(0.0);
      vec4 red    = blurredContent(toScreen(refrLocal + disp));
      acc.r += red.r / 3.5; acc.a += red.a / 7.0;
      vec4 orange = blurredContent(toScreen(refrLocal + disp * (2.0/3.0)));
      acc.r += orange.r / 3.5; acc.g += orange.g / 7.0; acc.a += orange.a / 7.0;
      vec4 yellow = blurredContent(toScreen(refrLocal + disp * (1.0/3.0)));
      acc.r += yellow.r / 3.5; acc.g += yellow.g / 3.5; acc.a += yellow.a / 7.0;
      vec4 green  = blurredContent(toScreen(refrLocal));
      acc.g += green.g / 3.5; acc.a += green.a / 7.0;
      vec4 cyan   = blurredContent(toScreen(refrLocal - disp * (1.0/3.0)));
      acc.g += cyan.g / 3.5; acc.b += cyan.b / 3.0; acc.a += cyan.a / 7.0;
      vec4 blue   = blurredContent(toScreen(refrLocal - disp * (2.0/3.0)));
      acc.b += blue.b / 3.0; acc.a += blue.a / 7.0;
      vec4 purple = blurredContent(toScreen(refrLocal - disp));
      acc.r += purple.r / 7.0; acc.b += purple.b / 3.0; acc.a += purple.a / 7.0;
      color = acc;
    } else {
      color = blurredContent(toScreen(refrLocal));
    }

    // ---------- ColorFilter.tint（BottomTabs 隐藏标签层用 accent 蓝染色）
    if (uTintEnable == 1) {
      color.rgb = tintConst(color, uTintColor);
    }

    // ---------- onDrawSurface（形状内绘制）
    if (uSurfaceColor.a > 0.0) {
      if (uSurfaceHue == 1) {
        color.rgb = hueBlend(color.rgb, uSurfaceColor.rgb);
      }
      color.rgb = mix(color.rgb, uSurfaceColor.rgb, uSurfaceColor.a);
    }

    // ---------- 高光（Highlight.kt）
    // 描边宽度 strokeWidth = ceil(width)*2，被 clipOutline 裁到形状内侧，
    // 所以可见亮线只有内侧那一半 —— 即 inner ∈ [0, ceil(width)]，再按 blurRadius 虚化。
    //
    // 强度折算（对应原版的 Paint.alpha 与 shader alpha 相乘 + 预乘 alpha）：
    //   Plain  : paint.color = White@0.38，无 shader      -> 0.38 * cov
    //   Default: paint.color = White@0.5 (alpha=0.5)，shader 输出 (I,I,I,I)
    //            -> 预乘后 0.5^2 * I^2 = 0.25 * I^2
    //   Ambient: paint.color = White@0.38，shader 输出 (t*I,t*I,t*I,I)
    //            -> 预乘后 0.38^2 * I^2 = 0.1444 * I^2，且为 SrcOver
    if (uHighlightStyle != 0 && uHiAlpha > 0.0 && uHiHalfWidth > 0.0) {
      float inner = -sd;
      float band = uHiHalfWidth;
      float cov = 1.0 - smoothstep(band * 0.55, band * 1.7 + uHiBlur * 2.0, inner);
      vec2 n = vec2(cos(uHiAngle), sin(uHiAngle));
      if (uHighlightStyle == 1) {
        // Plain：无 shader，整条描边均匀白色 (BlendMode.Plus)
        color.rgb += uHighlightColor.rgb * cov * uHiAlpha;
      } else if (uHighlightStyle == 2) {
        // Default：pow(|dot(grad, normal45)|, falloff) 调制描边 (BlendMode.Plus)
        float I = cov * pow(abs(dot(grad, n)), uHiFalloff);
        color.rgb += uHighlightColor.rgb * (uHiAlpha * I * I);
      } else {
        // Ambient：只保留朝向光源的半边，且用 DefaultBlendMode(SrcOver)
        float proj = dot(grad, n);
        float I = cov * pow(abs(proj), uHiFalloff);
        float t = step(0.0, proj);
        float pm = uHiAlpha * I * I;
        color.rgb = uHighlightColor.rgb * (pm * t) + color.rgb * (1.0 - pm);
      }
    }

    // ---------- 内层折射光环（bezel rim）
    // 薄薄一圈贴着内缘的亮边 + 向内的柔和浸润，模拟光从玻璃边缘折射进来。
    // 光源在左上：朝左上的边最亮，右下角留有较弱的反光（闭合成一整圈）。
    if (uRimShine > 0.0 && uRimWidth > 0.0) {
      float inner = max(-sd, 0.0);
      float rw = max(uRimWidth, 0.5);
      /* 细线贴内缘：只在极窄的一圈有亮度，不再向内拖一圈白雾 */
      float line = 1.0 - smoothstep(0.0, rw, inner);
      vec2 ln = vec2(-0.70710678, -0.70710678);
      float facing = clamp(dot(grad, ln) * 0.5 + 0.5, 0.0, 1.0);
      float lit = mix(0.15, 1.0, facing * facing);
      color.rgb += vec3(1.0) * (line * lit * uRimShine);
    }

    // ---------- 内阴影（InnerShadow.kt：clip 形状 + 偏移后 Clear -> 单侧暗影）
    if (uInnerShadowColor.a > 0.0 && uInnerShadowRadius > 0.0) {
      vec2 downLocal;
      toLocal(px - uInnerShadowOffset, downLocal);
      float sdDown = sdRoundedRect(downLocal, halfSize, radius);
      float blurIn = 1.0 - smoothstep(-uInnerShadowRadius, uInnerShadowRadius, sd);
      float shifted = 1.0 - smoothstep(-0.5, 0.5, sdDown);
      float mask = max(0.0, blurIn - shifted) * (1.0 - smoothstep(-0.5, 0.5, sd));
      color.rgb *= 1.0 - mask * uInnerShadowColor.a;
    }

    float shapeAlpha = 1.0 - smoothstep(-1.0, 1.0, sd);
    vec3 finalRgb = mix(baseRgb, color.rgb, shapeAlpha * uAlpha);
    // 叠加模式下 alpha 只能来自形状本身：读 backdrop.a 会把整块矩形又涂实。
    float outAlpha = (uOverlay == 1) ? shapeAlpha * uAlpha : backdrop.a;
    outColor = vec4(finalRgb, outAlpha);
  }`;

  /* 交互高光：触摸点径向光晕（InteractiveHighlight） */
  const TOUCH_FRAG = `#version 300 es
  precision highp float;
  out vec4 outColor;
  uniform sampler2D uContent;
  uniform vec2 uResolution;
  uniform vec4 uRect;
  uniform vec4 uRadii;
  uniform vec2 uTouchPos;
  uniform float uRadius;
  uniform float uProgress;
  uniform float uBaseAlpha;
  uniform float uGlowAlpha;
  uniform int   uOverlay;      // 1 = 叠加画布（透明预乘底，只给已有玻璃加光晕）
  ${SDF_COMMON}
  void main() {
    vec2 px = vec2(gl_FragCoord.x, uResolution.y - gl_FragCoord.y);
    vec4 base = rawContent(uContent, px, uResolution);
    vec2 local = (px - uRect.xy) - uRect.zw * 0.5;
    float dist = distance(px, uTouchPos);
    float glow = smoothstep(uRadius, uRadius * 0.5, dist);
    vec3 add = vec3(uBaseAlpha * uProgress + uGlowAlpha * uProgress * glow);
    float r = min(uRadii.x, min(uRadii.y, min(uRadii.z, uRadii.w)));
    float sd = sdRoundedRect(local, uRect.zw * 0.5, r);
    /* 原版遮罩：1 - smoothstep(-1,1,sd)（贴着形状边界的一圈 + 按压光晕）。
     * 叠加画布是透明预乘底：光晕要按覆盖度 base.a 加权，否则玻璃半透明边缘
     * 会被 SRC_ALPHA 混合二次加权放大成一圈白噪点。 */
    float m = 1.0 - smoothstep(-1.0, 1.0, sd);
    if (uOverlay == 1) {
      outColor = vec4(base.rgb + add * m * base.a, base.a);
    } else {
      outColor = vec4(base.rgb + add * m, base.a);
    }
  }
  `;

  /* Progressive blur 的 AlphaMask
   * 原版: drawPlainBackdrop { blur(4dp); runtimeShaderEffect("AlphaMask", ...) }
   *   blurAlpha = smoothstep(size.y, size.y * 0.5, coord.y)  -> 上半 1、下半渐隐到 0
   *   返回 mix(content * blurAlpha, tint * tintAlpha, 0.8)
   * 这里输出直通 alpha（不是预乘），配合引擎开启的 SRC_ALPHA 混合。 */
  const ALPHAMASK_FRAG = `#version 300 es
  precision highp float;
  out vec4 outColor;
  uniform sampler2D uContent;
  uniform vec2 uScreen;
  uniform vec4 uRect;      // x,y,w,h
  uniform vec4 uTint;
  uniform float uTintIntensity;
  uniform float uBlurRadius;
  ${SDF_COMMON}
  vec4 blurAt(vec2 px, float r) {
    vec4 sum = rawContent(uContent, px, uScreen) * 0.227027;
    float w[4]; float off[4];
    w[0]=0.1945946; w[1]=0.1216216; w[2]=0.054054; w[3]=0.016216;
    off[0]=1.0; off[1]=2.0; off[2]=3.0; off[3]=4.0;
    for (int i = 0; i < 4; i++) {
      vec2 dx = vec2(r * off[i] * 0.5, 0.0);
      vec2 dy = vec2(0.0, r * off[i] * 0.5);
      sum += (rawContent(uContent, px + dx, uScreen) + rawContent(uContent, px - dx, uScreen)) * w[i];
      sum += (rawContent(uContent, px + dy, uScreen) + rawContent(uContent, px - dy, uScreen)) * w[i];
    }
    return sum;
  }
  void main() {
    vec2 px = vec2(gl_FragCoord.x, uScreen.y - gl_FragCoord.y);
    vec4 c = blurAt(px, uBlurRadius);
    float a = smoothstep(uRect.w, uRect.w * 0.5, px.y - uRect.y);
    vec3 tinted = mix(c.rgb, uTint.rgb, uTintIntensity);
    outColor = vec4(tinted, a);
  }`;

  /* 纹理图层：把一张离屏 canvas（如文字段落、BottomTabs 的标签层）按 rect 画进 backdrop。
   * 用于 Magnifier —— 原版把文字作为 contentBackdrop 捕获，放大镜才能采样并放大文字。
   * 用于 BottomTabs —— 原版把「accent 染色的标签层」藏进 alpha(0) 的隐藏层被 thumb 折射，
   *   这里用 uTint（常量 RGB，保留 alpha，等价 ColorFilter.tint）+ uClip（只在该矩形内绘制）
   *   复刻：蓝色只出现在 thumb 胶囊覆盖的范围内。 */
  const LAYER_FRAG = `#version 300 es
  precision highp float;
  out vec4 outColor;
  uniform sampler2D uContent;
  uniform sampler2D uTex;
  uniform vec2 uScreen;
  uniform vec4 uRect;      // x,y,w,h (dpx, 左上原点)
  uniform vec3 uTint;      // ColorFilter.tint 常量色（RGB 替换，alpha 保留）
  uniform int  uTintEnable;
  uniform vec4 uClip;      // 裁剪矩形（dpx）
  uniform int  uUseClip;
  uniform int  uOverlay;   // 1 = 顶层叠加画布：只输出贴图本身（透明底），不混 backdrop
  void main() {
    vec2 px = vec2(gl_FragCoord.x, uScreen.y - gl_FragCoord.y);
    vec2 uv = (px - uRect.xy) / uRect.zw;
    if (uUseClip == 1) {
      if (px.x < uClip.x || px.y < uClip.y ||
          px.x > uClip.x + uClip.z || px.y > uClip.y + uClip.w) {
        if (uOverlay == 1) { outColor = vec4(0.0); return; }
        vec4 bgc = texture(uContent, vec2(px.x / uScreen.x, 1.0 - px.y / uScreen.y));
        outColor = bgc; return;
      }
    }
    if (uv.x < 0.0 || uv.y < 0.0 || uv.x > 1.0 || uv.y > 1.0) {
      if (uOverlay == 1) { outColor = vec4(0.0); return; }
      vec4 bgo = texture(uContent, vec2(px.x / uScreen.x, 1.0 - px.y / uScreen.y));
      outColor = bgo; return;
    }
    // UNPACK_FLIP_Y_WEBGL=false: 纹理 v=0 对应 canvas 顶行；屏幕 uv.y=0 也是顶部 -> 不翻转
    vec4 t = texture(uTex, uv);
    if (uTintEnable == 1) { t.rgb = uTint; }
    if (uOverlay == 1) { outColor = vec4(t.rgb, t.a); return; }
    vec4 bg = texture(uContent, vec2(px.x / uScreen.x, 1.0 - px.y / uScreen.y));
    outColor = vec4(mix(bg.rgb, t.rgb, t.a), bg.a);
  }`;

  /* 纯色矩形（toggle track / slider track 等 backdrop 图层） */
  const SOLID_FRAG = `#version 300 es
  precision highp float;
  out vec4 outColor;
  uniform sampler2D uContent;
  uniform vec2 uScreen;
  uniform vec4 uRect;
  uniform vec4 uColor;
  uniform vec4 uRadii;
  uniform int uOverlay;   // 1 = 顶层叠加画布：只输出轨道本身（直通 alpha），不混 backdrop
  ${SDF_COMMON}
  void main() {
    vec2 px = vec2(gl_FragCoord.x, uScreen.y - gl_FragCoord.y);
    vec2 local = (px - uRect.xy) - uRect.zw * 0.5;
    float r = min(uRadii.x, min(uRadii.y, min(uRadii.z, uRadii.w)));
    float sd = sdRoundedRect(local, uRect.zw * 0.5, r);
    float m = 1.0 - smoothstep(-1.0, 1.0, sd);
    /* 叠加模式：弹窗/浮层画布是透明叠加层，Solid 轨道（开关轨道、滑块轨道）
     * 也必须以直通 alpha 输出 —— 否则只有玻璃 thumb 被画出来、轨道整个消失，
     * 开关变成「一颗白球」、滑块也只剩一颗白球。 */
    if (uOverlay == 1) { outColor = vec4(uColor.rgb, uColor.a * m); return; }
    vec4 bg = rawContent(uContent, px, uScreen);
    outColor = vec4(mix(bg.rgb, uColor.rgb, uColor.a * m), bg.a);
  }
  `;

  return {
    VERT,
    WALLPAPER_FRAG,
    BLIT_FRAG,
    GLASS_FRAG,
    TOUCH_FRAG,
    ALPHAMASK_FRAG,
    SOLID_FRAG,
    LAYER_FRAG,
  };
})();
