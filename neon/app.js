import { startStage } from '../shared/stage.js?v=5';
import { createGL, program, target, texture, FULL_VS, Bloom, VIDEO_GLSL, uploadVideo, bind, drawTo } from '../shared/gl.js?v=5';
import { clamp, norm, cross, mix, dist } from '../shared/tracker.js?v=5';
import { makeHand, makeFace } from '../shared/demo.js?v=5';
import { SHAPES, SEGMENTS, BY_FINGERS } from './shapes.js?v=5';

const { gl, hdr } = createGL(document.querySelector('#gl'));
const hud = document.querySelector('#hud').getContext('2d');
const TRAIL = 20, STAMPS = 5, SPARKS = 420, FLOATS = 9;
const MAX = SEGMENTS * (TRAIL + 1 + STAMPS) + SPARKS + 80;

// ---------- drawing ----------
const lines = program(gl, `layout(location=0) in vec4 seg; layout(location=1) in vec4 col; layout(location=2) in float width;
uniform vec2 size; out vec3 c; out float d; out float w;
void main(){
  vec2 q=vec2(gl_VertexID&1,(gl_VertexID>>1)&1); vec2 a=seg.xy,b=seg.zw; vec2 t=b-a; float l=length(t); t=l>.001?t/l:vec2(1,0);
  float r=width*.5+1.2; vec2 p=mix(a,b,q.x)+vec2(-t.y,t.x)*(q.y*2.-1.)*r; d=(q.y*2.-1.)*r; w=width*.5; c=col.rgb*col.a;
  gl_Position=vec4(p/size*vec2(2,-2)+vec2(-1,1),0,1); }`,
  `in vec3 c; in float d; in float w; out vec4 o; void main(){ float e=1.-smoothstep(max(w-.8,0.),w+.9,abs(d)); o=vec4(c*e,e); }`);
const comp = program(gl, FULL_VS, VIDEO_GLSL + `uniform sampler2D glow,near,wide; uniform float dim; in vec2 uv; out vec4 o;
void main(){
  vec3 cam=camera(uv); float g=dot(cam,vec3(.3,.59,.11));
  vec3 room=mix(vec3(g),cam,.72)*dim*(1.-.55*pow(length(uv-.5)*1.25,2.5));
  vec3 spill=texture(wide,uv).rgb;                       // the shape lights whatever is near it
  room+=cam*min(spill*1.6,vec3(1.5));
  vec3 e=texture(glow,uv).rgb*1.15+texture(near,uv).rgb*.42;
  float hot=max(e.r,max(e.g,e.b)); e+=max(hot-1.1,0.)*.38;  // cores burn towards white
  o=vec4(room*(1.-.3*min(hot,1.))+1.-exp(-e*1.25),1); }`);
const bloom = new Bloom(gl, hdr, 6), camTex = texture(gl);
const data = new Float32Array(MAX * FLOATS); let count = 0, glow;
const vao = gl.createVertexArray(), buf = gl.createBuffer();
gl.bindVertexArray(vao); gl.bindBuffer(gl.ARRAY_BUFFER, buf); gl.bufferData(gl.ARRAY_BUFFER, data.byteLength, gl.DYNAMIC_DRAW);
[[0, 4, 0], [1, 4, 16], [2, 1, 32]].forEach(([l, n, o]) => { gl.enableVertexAttribArray(l); gl.vertexAttribPointer(l, n, gl.FLOAT, false, FLOATS * 4, o); gl.vertexAttribDivisor(l, 1); });
const plain = gl.createVertexArray();
function line(x1, y1, x2, y2, c, a, w) {
  if (count >= MAX || a < .004) return;
  const o = count++ * FLOATS; data[o] = x1; data[o + 1] = y1; data[o + 2] = x2; data[o + 3] = y2; data[o + 4] = c[0]; data[o + 5] = c[1]; data[o + 6] = c[2]; data[o + 7] = a; data[o + 8] = w;
}

// ---------- colour ----------
const COLORS = { orb: [.5, .66, 1], tetra: [1, .47, .13], octa: [1, .77, .2], cube: [1, .2, .68], icosa: [.12, .95, .72], tesseract: [.42, .42, 1], knot: [1, .3, .3], helix: [.35, .85, 1], saturn: [1, .62, .32] };
const PALETTES = ['By shape', 'Spectrum', 'Ice', 'Ember'];
let palette = 0, color = [...COLORS.orb];
const wheel = h => [0, 1 / 3, 2 / 3].map(o => .5 + .5 * Math.cos((h + o) * Math.PI * 2));
const goalColor = name => palette === 2 ? [.6, .82, 1] : palette === 3 ? [1, .4, .1] : COLORS[name];
const segColor = (base, i, time) => palette === 1 ? wheel(i / SEGMENTS + time * .08) : base;

// ---------- the shape ----------
let mode = 'auto', shown = 'orb', want = 'orb', wantSince = 0, morph = 1, spin = 0, spin4 = 0, visible = 0, grow = 1, lead = 1, twist = 0;
let pos = [0, 0, 0], vel = [0, 0, 0], radius = 100, axes = [[1, 0, 0], [0, 1, 0], [0, 0, 1]], placed = false;
let from = Float32Array.from(SHAPES.orb), local = Float32Array.from(SHAPES.orb);
const flat = new Float32Array(SEGMENTS * 6), trail = [], stamps = []; let trailAt = 0, fistFor = 0, fistDone = false, readout = '';
const ease = t => t < .5 ? 4 * t * t * t : 1 - (2 - 2 * t) ** 3 / 2;

function setShape(name) { if (name === shown) return; from.set(local); shown = name; morph = 0; twist = 1; burst(60, 260); }

function buildLocal() {
  const to = SHAPES[shown];
  if (morph >= 1) { local.set(to); return; }
  for (let i = 0; i < SEGMENTS; i++) {
    const t = ease(clamp(morph * 1.5 - i / SEGMENTS * .5)), puff = 1 + Math.sin(t * Math.PI) * .22;
    for (let k = i * 8; k < i * 8 + 8; k++) local[k] = (from[k] + (to[k] - from[k]) * t) * puff;
  }
}
/** Local 4D points to screen pixels. Writes x, y, depth for each segment end. */
function project(src, out, at, R, r, s3, s4, view) {
  const c3 = Math.cos(s3), n3 = Math.sin(s3), c4 = Math.cos(s4), n4 = Math.sin(s4), D = view.H * 1.5;
  const tilt = .32, ct = Math.cos(tilt), st = Math.sin(tilt);
  for (let i = 0; i < SEGMENTS * 2; i++) {
    let x = src[i * 4], y = src[i * 4 + 1], z = src[i * 4 + 2], w = src[i * 4 + 3];
    [z, w] = [z * c4 - w * n4, z * n4 + w * c4];
    const k = 1 / (1 - w * .42); x *= k; y *= k; z *= k;
    [x, z] = [x * c3 + z * n3, z * c3 - x * n3];
    [y, z] = [y * ct - z * st, y * st + z * ct];
    const X = (R[0][0] * x + R[1][0] * y + R[2][0] * z) * r, Y = (R[0][1] * x + R[1][1] * y + R[2][1] * z) * r, Z = (R[0][2] * x + R[1][2] * y + R[2][2] * z) * r;
    const p = D / Math.max(D * .2, D - Z);
    out[i * 3] = at[0] + X * p; out[i * 3 + 1] = at[1] + Y * p; out[i * 3 + 2] = Z / r;
  }
}

// ---------- sparks ----------
const sparks = Array.from({ length: SPARKS }, () => ({ life: 0 })); let next = 0;
function burst(n, power) {
  if (visible < .3) return;
  for (let i = 0; i < n; i++) {
    const k = (Math.random() * SEGMENTS * 2 | 0) * 3, p = sparks[next++ % SPARKS], a = Math.random() * 6.283, s = power * (.2 + Math.random());
    Object.assign(p, { x: flat[k], y: flat[k + 1], vx: vel[0] * .4 + Math.cos(a) * s, vy: vel[1] * .4 + Math.sin(a) * s, life: 1, rate: .9 + Math.random() * 1.6, c: [...color] });
  }
}

// ---------- each frame ----------
const LINKS = [[0, 1], [1, 2], [2, 3], [3, 4], [0, 5], [5, 6], [6, 7], [7, 8], [5, 9], [9, 10], [10, 11], [11, 12], [9, 13], [13, 14], [14, 15], [15, 16], [13, 17], [17, 18], [18, 19], [19, 20], [0, 17]];

function frame({ hands, source, dt, time, now, view, live, ready }) {
  let main = hands.find(h => h.id === lead);
  if (!main && hands.length) { main = [...hands].sort((a, b) => b.center[0] - a.center[0])[0]; lead = main.id; }
  const other = hands.find(h => h !== main);
  visible += ((main ? 1 : 0) - visible) * (1 - Math.exp(-dt * (main ? 7 : 4)));

  if (main) {
    const name = mode === 'auto' ? BY_FINGERS[main.fingers] : mode;
    if (name !== want) { want = name; wantSince = now; }
    if (want !== shown && now - wantSince > (mode === 'auto' ? 190 : 0)) setShape(want);

    if (other && !other.fist) { const g = clamp((other.gap - .22) / 1.15); grow += (.55 + g * 1.75 - grow) * (1 - Math.exp(-dt * 9)); }
    const cap = Math.min(view.W, view.H) * .36;
    const r = Math.min(main.palm * 1.15 * grow, cap); radius += (r - radius) * (1 - Math.exp(-dt * 10));
    const aim = [main.center[0] + main.up[0] * (main.palm * 1.3 + radius * .8), main.center[1] + main.up[1] * (main.palm * 1.3 + radius * .8), 0];
    aim[0] = clamp(aim[0], radius * .5, view.W - radius * .5); aim[1] = clamp(aim[1], radius * .92, view.H - radius * .3);
    if (!placed || visible < .05) { pos = [...aim]; vel = [0, 0, 0]; placed = true; trail.length = 0; }
    for (let i = 0; i < 2; i++) { vel[i] += ((aim[i] - pos[i]) * 170 - vel[i] * 21) * dt; pos[i] += vel[i] * dt; }

    // hand axes, y down: right across the knuckles, up along the palm
    let x = main.side[0] < 0 ? main.side.map(v => -v) : main.side;
    const k = 1 - Math.exp(-dt * 11);
    const y = norm(mix(axes[1], main.up.map(v => -v), k)); x = norm(mix(axes[0], x, k));
    const z = norm(cross(x, y)); axes = [cross(y, z), y, z];
  }
  const speed = Math.hypot(vel[0], vel[1]);
  twist *= Math.exp(-dt * 3);
  spin += dt * (.55 + speed / 900 + twist * 5); spin4 += dt * (.7 + twist * 2);
  morph = Math.min(1, morph + dt / .75);
  const g = goalColor(shown); color = color.map((c, i) => c + (g[i] - c) * (1 - Math.exp(-dt * 7)));
  buildLocal();
  const born = 1 - (1 - visible) ** 3;
  project(local, flat, pos, axes, radius * born, spin, spin4, view);
  if (main && speed > view.H * .9) burst(Math.min(8, speed / view.H * 3 | 0), 90);

  trailAt += dt;
  if (trailAt > .021) { trailAt = 0; trail.unshift(trail.length >= TRAIL ? trail.pop() : { p: new Float32Array(flat.length) }); trail[0].p.set(flat); trail[0].c = [...color]; }

  // the other hand's fist leaves a copy behind
  if (other?.fist && visible > .8) {
    fistFor += dt;
    if (fistFor > .3 && !fistDone) {
      fistDone = true; if (stamps.length >= STAMPS) stamps.shift();
      stamps.push({ local: SHAPES[shown], pos: [...pos], axes: axes.map(a => [...a]), r: radius, spin, spin4, color: [...color], age: 0 });
      burst(80, 340); stage.toast('Copy placed');
    }
  } else { fistFor = 0; fistDone = false; }

  // ---------- lines ----------
  count = 0;
  const thick = clamp(radius / 62, 1.7, 4.2) , a0 = visible;
  trail.forEach((t, h) => {
    const f = (1 - (h + 1) / (TRAIL + 1)) ** 1.7 * .3 * a0;
    for (let i = 0; i < SEGMENTS; i++) { const o = i * 6; line(t.p[o], t.p[o + 1], t.p[o + 3], t.p[o + 4], segColor(t.c, i, time), f, thick * .62); }
  });
  const solid = (p, c, a) => { for (let i = 0; i < SEGMENTS; i++) { const o = i * 6, d = (p[o + 2] + p[o + 5]) * .5; line(p[o], p[o + 1], p[o + 3], p[o + 4], segColor(c, i, time), a * clamp(.95 + d * .5, .35, 1.6), thick * clamp(1 + d * .3, .6, 1.5)); } };
  solid(flat, color, a0);
  for (let i = stamps.length - 1; i >= 0; i--) {
    const s = stamps[i]; s.age += dt; if (s.age > 16) { stamps.splice(i, 1); continue; }
    s.spin += dt * .4; s.spin4 += dt * .5;
    project(s.local, tmp, [s.pos[0], s.pos[1] + Math.sin(s.age * 1.1) * 7, 0], s.axes, s.r, s.spin, s.spin4, view);
    solid(tmp, s.color, .62 * Math.min(1, (16 - s.age) / 3));
  }
  for (const p of sparks) if (p.life > 0) {
    p.life -= dt * p.rate; p.vx *= 1 - 1.8 * dt; p.vy = p.vy * (1 - 1.8 * dt) + 130 * dt; p.x += p.vx * dt; p.y += p.vy * dt;
    if (p.life > 0) line(p.x, p.y, p.x - p.vx * .022 - .8, p.y - p.vy * .022, p.c, p.life * 1.5, 1.6);
  }
  if (live) for (const h of hands) for (const [a, b] of LINKS) line(h.pts[a][0], h.pts[a][1], h.pts[b][0], h.pts[b][1], color, h === main ? .28 : .2, 1.1);

  // ---------- passes ----------
  drawTo(gl, glow); gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT);
  gl.useProgram(lines.p); gl.uniform2f(lines.u.size, view.W, view.H);
  gl.bindVertexArray(vao); gl.bindBuffer(gl.ARRAY_BUFFER, buf); gl.bufferSubData(gl.ARRAY_BUFFER, 0, data, 0, count * FLOATS);
  gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE); gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, count);
  gl.bindVertexArray(plain);
  const { near, wide } = bloom.run(glow);
  uploadVideo(gl, camTex, source);
  drawTo(gl, null); gl.useProgram(comp.p);
  bind(gl, 0, glow.tex, comp.u.glow); bind(gl, 1, near, comp.u.near); bind(gl, 2, wide, comp.u.wide); bind(gl, 3, camTex, comp.u.video);
  gl.uniform4fv(comp.u.crop, view.crop); gl.uniform1f(comp.u.dim, .82 - .2 * visible);
  gl.drawArrays(gl.TRIANGLES, 0, 3);

  // a thin measure between thumb and index shows what is setting the size
  hud.setTransform(view.dpr, 0, 0, view.dpr, 0, 0); hud.clearRect(0, 0, view.W, view.H);
  if (main && other && !other.fist) {
    const a = other.pts[4], b = other.pts[8];
    hud.strokeStyle = 'rgba(255,255,255,.75)'; hud.lineWidth = 1.2; hud.setLineDash([3, 5]); hud.beginPath(); hud.moveTo(a[0], a[1]); hud.lineTo(b[0], b[1]); hud.stroke(); hud.setLineDash([]);
    for (const p of [a, b]) { hud.beginPath(); hud.arc(p[0], p[1], 5, 0, 7); hud.stroke(); }
    hud.font = '500 11px Martian, monospace'; hud.fillStyle = '#fff'; hud.fillText('×' + grow.toFixed(2), Math.max(a[0], b[0]) + 12, (a[1] + b[1]) / 2 + 4);
  }
  if (ready && !hands.length) { hud.font = '500 17px Instrument, sans-serif'; hud.textAlign = 'center'; hud.fillStyle = 'rgba(255,255,255,.85)'; hud.fillText('Raise a hand', view.W / 2, view.H / 2); hud.textAlign = 'left'; }
  readout = main ? `${main.fingers} finger${main.fingers === 1 ? '' : 's'}  ×${grow.toFixed(2)}` : 'no hand';
}
const tmp = new Float32Array(SEGMENTS * 6);

// ---------- demo performer ----------
const OPEN = [[0, 0, 0, 0, 0], [0, 1, 0, 0, 0], [0, 1, 1, 0, 0], [0, 1, 1, 1, 0], [0, 1, 1, 1, 1], [1, 1, 1, 1, 1]];
let mouse = null; const open = [1, 1, 1, 1, 1];
addEventListener('pointermove', e => { mouse = { x: e.clientX, y: e.clientY, t: performance.now() }; });
function demo(t, { W, H }) {
  const s = Math.min(W * .3, H * .2), n = [3, 4, 5, 2, 1, 0][(t / 3.2 | 0) % 6];
  open.forEach((v, i) => { open[i] += (OPEN[n][i] - v) * .16; });
  const wide = W > H;
  let x = W * (wide ? .64 : .66) + Math.sin(t * .8) * W * .035, y = H * (wide ? .74 : .66) + Math.sin(t * 1.3) * H * .02;
  if (mouse && performance.now() - mouse.t < 4000) { x = mouse.x; y = Math.min(H * .9, mouse.y + s * 2.2); }
  return {
    face: makeFace({ x: W * (wide ? .43 : .42) + Math.sin(t * .5) * 8, y: H * .46, cm: Math.min(W * .017, H * .0145), yaw: .28 + Math.sin(t * .7) * .12, pitch: -.05, roll: -.05 }), hands: [
      makeHand({ id: 1, x, y, size: s, open, roll: Math.sin(t * .9) * .3, yaw: Math.sin(t * .6) * .35 }),
      makeHand({ id: 2, x: W * (wide ? .27 : .2), y: H * .72, size: s * .92, open: [1, 1, .25, .2, .15], pinch: .55 + .4 * Math.sin(t * 1.05), roll: .12, left: true })],
  };
}

const modes = [...document.querySelectorAll('[data-mode]')];
const setMode = m => { mode = m; modes.forEach(b => b.setAttribute('aria-pressed', b.dataset.mode === m)); };
modes.forEach(b => b.onclick = () => setMode(b.dataset.mode));
const colors = () => { palette = (palette + 1) % PALETTES.length; stage.toast('Colours: ' + PALETTES[palette]); };

const stage = startStage({
  name: 'handlight', demoTip: 'Move the pointer to carry the shape', frame, demo,
  resize(v) { glow?.free(); glow = target(gl, hdr, v.W * v.gl, v.H * v.gl); bloom.resize(glow.w, glow.h); trail.length = 0; placed = false; },
  reset() { lead = null; placed = false; trail.length = 0; stamps.length = 0; visible = 0; grow = 1; },
  status(s) { document.querySelector('#status').textContent = `${readout}  ${Math.round(s.fps)} fps`; },
  actions: { color: colors }, key(k) { if (k === 'c') colors(); },
});
