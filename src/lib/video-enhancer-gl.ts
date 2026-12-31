import type { EnhanceSettings } from "./video-enhancer";

/**
 * WebGL enhancement pipeline (single fragment shader):
 *  - edge-aware (bilateral-style) denoise
 *  - unsharp-mask sharpening (detail = original - gaussian blur)
 *  - clarity: larger-radius unsharp restricted to mid-tones
 *  - brightness / contrast / saturation / vibrance / warmth
 *  - debanding dither
 * Upscaling uses GPU bilinear sampling of the source texture plus the
 * sharpening pass, which looks visibly crisper than plain canvas scaling.
 * Returns null when WebGL is unavailable so callers can fall back.
 */

const VERT = `
attribute vec2 a_pos;
varying vec2 v_uv;
void main() {
  v_uv = a_pos * 0.5 + 0.5;
  gl_Position = vec4(a_pos, 0.0, 1.0);
}`;

const FRAG = `
precision PRECISION float;
varying vec2 v_uv;
uniform sampler2D u_tex;
uniform vec2 u_texel;      // 1 / source size
uniform float u_sharpen;   // 0..~1.6
uniform float u_clarity;   // 0..~1.0
uniform float u_denoise;   // 0..1
uniform float u_brightness;
uniform float u_contrast;
uniform float u_saturation;
uniform float u_vibrance;  // 0..1
uniform float u_warmth;    // -0.5..0.5

float luma(vec3 c) { return dot(c, vec3(0.2126, 0.7152, 0.0722)); }

void main() {
  // Flip Y: video texture rows are top-down.
  vec2 uv = vec2(v_uv.x, 1.0 - v_uv.y);
  vec3 center = texture2D(u_tex, uv).rgb;

  // 3x3 neighbourhood (1 texel) for denoise + fine unsharp blur.
  vec3 n[8];
  n[0] = texture2D(u_tex, uv + u_texel * vec2(-1.0, -1.0)).rgb;
  n[1] = texture2D(u_tex, uv + u_texel * vec2( 0.0, -1.0)).rgb;
  n[2] = texture2D(u_tex, uv + u_texel * vec2( 1.0, -1.0)).rgb;
  n[3] = texture2D(u_tex, uv + u_texel * vec2(-1.0,  0.0)).rgb;
  n[4] = texture2D(u_tex, uv + u_texel * vec2( 1.0,  0.0)).rgb;
  n[5] = texture2D(u_tex, uv + u_texel * vec2(-1.0,  1.0)).rgb;
  n[6] = texture2D(u_tex, uv + u_texel * vec2( 0.0,  1.0)).rgb;
  n[7] = texture2D(u_tex, uv + u_texel * vec2( 1.0,  1.0)).rgb;

  // Gaussian blur approximation (weights 4/2/1, sum 16).
  vec3 blur = (center * 4.0
    + (n[1] + n[3] + n[4] + n[6]) * 2.0
    + (n[0] + n[2] + n[5] + n[7])) / 16.0;

  // Edge-aware denoise: average neighbours only when their luma is close
  // to the center, so edges/text stay sharp while flat areas get cleaned.
  vec3 denoised = center;
  if (u_denoise > 0.001) {
    float cl = luma(center);
    float sigma = mix(0.02, 0.16, u_denoise);
    vec3 acc = center * 2.0;
    float wsum = 2.0;
    // Unrolled: indexing an array with a loop index fails to compile on
    // some mobile (Mali) GLSL ES 1.0 drivers.
    float d; float w;
    d = abs(luma(n[0]) - cl); w = exp(-(d * d) / (2.0 * sigma * sigma)); acc += n[0] * w; wsum += w;
    d = abs(luma(n[1]) - cl); w = exp(-(d * d) / (2.0 * sigma * sigma)); acc += n[1] * w; wsum += w;
    d = abs(luma(n[2]) - cl); w = exp(-(d * d) / (2.0 * sigma * sigma)); acc += n[2] * w; wsum += w;
    d = abs(luma(n[3]) - cl); w = exp(-(d * d) / (2.0 * sigma * sigma)); acc += n[3] * w; wsum += w;
    d = abs(luma(n[4]) - cl); w = exp(-(d * d) / (2.0 * sigma * sigma)); acc += n[4] * w; wsum += w;
    d = abs(luma(n[5]) - cl); w = exp(-(d * d) / (2.0 * sigma * sigma)); acc += n[5] * w; wsum += w;
    d = abs(luma(n[6]) - cl); w = exp(-(d * d) / (2.0 * sigma * sigma)); acc += n[6] * w; wsum += w;
    d = abs(luma(n[7]) - cl); w = exp(-(d * d) / (2.0 * sigma * sigma)); acc += n[7] * w; wsum += w;
    denoised = mix(center, acc / wsum, min(1.0, u_denoise * 1.15));
  }

  // Clarity blur: wider radius samples (4 texels) for local contrast.
  vec3 wide = (
      texture2D(u_tex, uv + u_texel * vec2(-4.0, 0.0)).rgb
    + texture2D(u_tex, uv + u_texel * vec2( 4.0, 0.0)).rgb
    + texture2D(u_tex, uv + u_texel * vec2(0.0, -4.0)).rgb
    + texture2D(u_tex, uv + u_texel * vec2(0.0,  4.0)).rgb
    + texture2D(u_tex, uv + u_texel * vec2(-3.0, -3.0)).rgb
    + texture2D(u_tex, uv + u_texel * vec2( 3.0, -3.0)).rgb
    + texture2D(u_tex, uv + u_texel * vec2(-3.0,  3.0)).rgb
    + texture2D(u_tex, uv + u_texel * vec2( 3.0,  3.0)).rgb
  ) / 8.0;

  vec3 col = denoised;
  // Unsharp mask: add back fine detail (from denoised base vs blur).
  col += (denoised - blur) * u_sharpen;
  // Clarity: local contrast, strongest in mid-tones, gentle at extremes.
  float mid = 1.0 - abs(luma(col) * 2.0 - 1.0);
  col += (denoised - wide) * u_clarity * (0.35 + 0.65 * mid);

  // Color grade.
  col *= u_brightness;
  col = (col - 0.5) * u_contrast + 0.5;
  float l = luma(col);
  col = mix(vec3(l), col, u_saturation);
  // Vibrance: boost muted colors more than already-saturated ones.
  float mx = max(col.r, max(col.g, col.b));
  float mn = min(col.r, min(col.g, col.b));
  float sat = mx <= 0.0 ? 0.0 : (mx - mn) / mx;
  col = mix(vec3(luma(col)), col, 1.0 + u_vibrance * (1.0 - sat) * 0.9);
  // Warmth: shift red/blue balance.
  col.r += u_warmth * 0.06;
  col.b -= u_warmth * 0.06;

  // Debanding dither (tiny ordered noise, invisible but breaks banding
  // in sky/gradient areas after contrast boosts).
  float dither = fract(sin(dot(gl_FragCoord.xy, vec2(12.9898, 78.233))) * 43758.5453);
  col += (dither - 0.5) / 255.0;

  gl_FragColor = vec4(clamp(col, 0.0, 1.0), 1.0);
}`;

export class VideoEnhancerGL {
  private gl: WebGLRenderingContext;
  private program: WebGLProgram;
  private texture: WebGLTexture;
  private uniforms: Record<string, WebGLUniformLocation | null> = {};
  readonly canvas: HTMLCanvasElement;

  private constructor(canvas: HTMLCanvasElement, gl: WebGLRenderingContext, program: WebGLProgram) {
    this.canvas = canvas;
    this.gl = gl;
    this.program = program;
    const tex = gl.createTexture();
    if (!tex) throw new Error("no texture");
    this.texture = tex;
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);

    const buffer = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
    const pos = gl.getAttribLocation(program, "a_pos");
    gl.enableVertexAttribArray(pos);
    gl.vertexAttribPointer(pos, 2, gl.FLOAT, false, 0, 0);

    for (const name of [
      "u_tex",
      "u_texel",
      "u_sharpen",
      "u_clarity",
      "u_denoise",
      "u_brightness",
      "u_contrast",
      "u_saturation",
      "u_vibrance",
      "u_warmth",
    ]) {
      this.uniforms[name] = gl.getUniformLocation(program, name);
    }
  }

  static create(
    canvas: HTMLCanvasElement,
    opts?: { preserveDrawingBuffer?: boolean },
  ): VideoEnhancerGL | null {
    try {
      const gl = (canvas.getContext("webgl", {
        // Preview/snapshot need the buffer preserved; the export canvas is
        // captured frame-by-frame and runs faster without it on phones.
        preserveDrawingBuffer: opts?.preserveDrawingBuffer ?? true,
        antialias: false,
        powerPreference: "high-performance",
      }) ?? canvas.getContext("experimental-webgl")) as WebGLRenderingContext | null;
      if (!gl) return null;
      const compile = (type: number, src: string) => {
        const shader = gl.createShader(type);
        if (!shader) return null;
        gl.shaderSource(shader, src);
        gl.compileShader(shader);
        if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
          gl.deleteShader(shader);
          return null;
        }
        return shader;
      };
      const vert = compile(gl.VERTEX_SHADER, VERT);
      // Some mobile GPUs lack highp in the fragment shader; fall back.
      const frag =
        compile(gl.FRAGMENT_SHADER, FRAG.replace("PRECISION", "highp")) ??
        compile(gl.FRAGMENT_SHADER, FRAG.replace("PRECISION", "mediump"));
      if (!vert || !frag) return null;
      const program = gl.createProgram();
      if (!program) return null;
      gl.attachShader(program, vert);
      gl.attachShader(program, frag);
      gl.linkProgram(program);
      if (!gl.getProgramParameter(program, gl.LINK_STATUS)) return null;
      return new VideoEnhancerGL(canvas, gl, program);
    } catch {
      return null;
    }
  }

  /** Render one enhanced frame of `video` into the canvas at canvas size. */
  render(video: HTMLVideoElement, s: EnhanceSettings): boolean {
    const { gl, canvas } = this;
    if (video.readyState < 2 || video.videoWidth === 0 || gl.isContextLost()) return false;
    try {
      gl.viewport(0, 0, canvas.width, canvas.height);
      gl.useProgram(this.program);
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, this.texture);
      gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, video);
      const u = this.uniforms;
      gl.uniform1i(u['u_tex'] ?? null, 0);
      gl.uniform2f(u['u_texel'] ?? null, 1 / video.videoWidth, 1 / video.videoHeight);
      gl.uniform1f(u['u_sharpen'] ?? null, (s.sharpen / 100) * 1.7);
      gl.uniform1f(u['u_clarity'] ?? null, (s.clarity / 100) * 1.1);
      gl.uniform1f(u['u_denoise'] ?? null, s.smoothing / 100);
      gl.uniform1f(u['u_brightness'] ?? null, s.brightness / 100);
      gl.uniform1f(u['u_contrast'] ?? null, s.contrast / 100);
      gl.uniform1f(u['u_saturation'] ?? null, s.saturation / 100);
      gl.uniform1f(u['u_vibrance'] ?? null, s.vibrance / 100);
      gl.uniform1f(u['u_warmth'] ?? null, s.warmth / 100);
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
      return true;
    } catch {
      return false;
    }
  }

  dispose() {
    try {
      this.gl.getExtension("WEBGL_lose_context")?.loseContext();
    } catch {
      /* already gone */
    }
  }
}
