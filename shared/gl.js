// Small WebGL2 toolkit: programs, render targets, video texture and bloom.

export function createGL(canvas) {
  const gl = canvas.getContext('webgl2', { antialias: false, alpha: false, powerPreference: 'high-performance' });
  if (!gl) {
    const text = '3D graphics (WebGL 2) are off in this browser, so the effect cannot run. Try a current Chrome, Edge, Safari or Firefox.';
    const msg = document.querySelector('#msg');
    if (msg) { msg.className = 'bad'; msg.textContent = text; document.querySelectorAll('#go, #demo').forEach(b => { b.disabled = true; }); }
    throw new Error(text);
  }
  const hdr = !!(gl.getExtension('EXT_color_buffer_float') || gl.getExtension('EXT_color_buffer_half_float'));
  gl.getExtension('OES_texture_float_linear');
  gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
  return { gl, hdr };
}

/** True when the browser draws 3D on the processor instead of a graphics card. */
export function isSoftware(gl) {
  const info = gl?.getExtension('WEBGL_debug_renderer_info');
  return !gl || /swiftshader|llvmpipe|basic render/i.test(info ? gl.getParameter(info.UNMASKED_RENDERER_WEBGL) : '');
}

export function program(gl, vs, fs) {
  const p = gl.createProgram();
  for (const [type, src] of [[gl.VERTEX_SHADER, vs], [gl.FRAGMENT_SHADER, fs]]) {
    const s = gl.createShader(type);
    gl.shaderSource(s, '#version 300 es\nprecision highp float;\n' + src);
    gl.compileShader(s);
    if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s));
    gl.attachShader(p, s);
  }
  gl.linkProgram(p);
  if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(p));
  const u = {};
  for (let i = 0; i < gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS); i++) {
    const name = gl.getActiveUniform(p, i).name.replace('[0]', '');
    u[name] = gl.getUniformLocation(p, name);
  }
  return { p, u };
}

export function texture(gl) {
  const t = gl.createTexture();
  gl.bindTexture(gl.TEXTURE_2D, t);
  for (const k of ['MIN_FILTER', 'MAG_FILTER']) gl.texParameteri(gl.TEXTURE_2D, gl['TEXTURE_' + k], gl.LINEAR);
  for (const k of ['WRAP_S', 'WRAP_T']) gl.texParameteri(gl.TEXTURE_2D, gl['TEXTURE_' + k], gl.CLAMP_TO_EDGE);
  return t;
}

export function target(gl, hdr, w, h) {
  w = Math.max(1, w | 0); h = Math.max(1, h | 0);
  const tex = texture(gl), fb = gl.createFramebuffer();
  if (hdr) gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA16F, w, h, 0, gl.RGBA, gl.HALF_FLOAT, null);
  else gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, w, h, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
  gl.bindFramebuffer(gl.FRAMEBUFFER, fb);
  gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0);
  return { tex, fb, w, h, free() { gl.deleteTexture(tex); gl.deleteFramebuffer(fb); } };
}

export const FULL_VS = `out vec2 uv;
void main(){ vec2 p=vec2((gl_VertexID<<1)&2,gl_VertexID&2); uv=p; gl_Position=vec4(p*2.-1.,0,1); }`;

export function bind(gl, unit, tex, loc) {
  gl.activeTexture(gl.TEXTURE0 + unit);
  gl.bindTexture(gl.TEXTURE_2D, tex);
  gl.uniform1i(loc, unit);
}

export function drawTo(gl, t) {
  gl.bindFramebuffer(gl.FRAMEBUFFER, t ? t.fb : null);
  gl.viewport(0, 0, t ? t.w : gl.drawingBufferWidth, t ? t.h : gl.drawingBufferHeight);
}

/** Dual-filter bloom: a chain of half-size blurs added back together. */
export class Bloom {
  constructor(gl, hdr, levels = 5) {
    Object.assign(this, { gl, hdr, levels, chain: [] });
    this.down = program(gl, FULL_VS, `uniform sampler2D t; uniform vec2 px; in vec2 uv; out vec4 o;
      void main(){ o=texture(t,uv)*.5; o+=(texture(t,uv+px)+texture(t,uv-px)+texture(t,uv+vec2(px.x,-px.y))+texture(t,uv+vec2(-px.x,px.y)))*.125; }`);
    this.up = program(gl, FULL_VS, `uniform sampler2D t; uniform vec2 px; uniform float k; in vec2 uv; out vec4 o;
      void main(){ o=texture(t,uv+vec2(px.x*2.,0))+texture(t,uv-vec2(px.x*2.,0))+texture(t,uv+vec2(0,px.y*2.))+texture(t,uv-vec2(0,px.y*2.));
        o+=2.*(texture(t,uv+px)+texture(t,uv-px)+texture(t,uv+vec2(px.x,-px.y))+texture(t,uv+vec2(-px.x,px.y))); o*=k/12.; }`);
  }
  resize(w, h) {
    this.chain.forEach(c => c.free());
    this.chain = Array.from({ length: this.levels }, (_, i) => target(this.gl, this.hdr, w >> (i + 1), h >> (i + 1)));
  }
  /** Returns { near, wide }: a tight halo and a very soft room light. */
  run(src) {
    const { gl, chain, down, up } = this;
    gl.disable(gl.BLEND);
    gl.useProgram(down.p);
    let from = src;
    for (const c of chain) {
      drawTo(gl, c); bind(gl, 0, from.tex, down.u.t);
      gl.uniform2f(down.u.px, 1 / from.w, 1 / from.h);
      gl.drawArrays(gl.TRIANGLES, 0, 3); from = c;
    }
    gl.useProgram(up.p); gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE);
    for (let i = chain.length - 1; i > 0; i--) {
      const a = chain[i], b = chain[i - 1];
      drawTo(gl, b); bind(gl, 0, a.tex, up.u.t);
      gl.uniform2f(up.u.px, .5 / a.w, .5 / a.h); gl.uniform1f(up.u.k, .85);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
    }
    gl.disable(gl.BLEND);
    return { near: chain[0].tex, wide: chain[chain.length - 1].tex };
  }
}

/** GLSL: samples the camera cropped to fill the screen, like object-fit: cover. */
export const VIDEO_GLSL = `uniform sampler2D video; uniform vec4 crop;
vec3 camera(vec2 uv){ return texture(video, vec2(crop.x+uv.x*crop.z, crop.y+(1.-uv.y)*crop.w)).rgb; }`;

export function uploadVideo(gl, tex, source) {
  gl.activeTexture(gl.TEXTURE7);
  gl.bindTexture(gl.TEXTURE_2D, tex);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGB, gl.RGB, gl.UNSIGNED_BYTE, source);
}
