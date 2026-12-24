import { startStage } from '../shared/stage.js';
import { createGL, program, target, texture, FULL_VS, Bloom, VIDEO_GLSL, uploadVideo, bind, drawTo } from '../shared/gl.js';
import { clamp, norm, cross, mix, sub, add, mul, dot, len, dist } from '../shared/tracker.js';
import { makeHand, makeFace } from '../shared/demo.js';

const { gl, hdr } = createGL(document.querySelector('#gl'));
const hud = document.querySelector('#hud').getContext('2d');
const MAXW = 8, MIN = 54;

// ---------- bones ----------
const bone = program(gl, `layout(location=0) in vec3 p; layout(location=1) in vec3 n; uniform mat3 m; uniform vec3 at; uniform vec2 size; uniform mat3 nm; uniform float deep; out vec3 N; out vec3 L; out float K;
void main(){ vec3 q=m*p+at; N=nm*n; L=p; K=deep>0.?mix(.2,1.15,smoothstep(-.45,.65,(q.z-at.z)/deep)):1.; gl_Position=vec4(q.xy/size*2.-1.,0,1); }`,   // orthographic, so it lines up with the picture
  `in vec3 N; in vec3 L; in float K; uniform float gain,grain,core; out vec4 o;
float h(vec3 p){ p=fract(p*.3183+.1); p*=17.; return fract(p.x*p.y*p.z*(p.x+p.y+p.z)); }
float noise(vec3 x){ vec3 i=floor(x),f=fract(x); f=f*f*(3.-2.*f);
  return mix(mix(mix(h(i),h(i+vec3(1,0,0)),f.x),mix(h(i+vec3(0,1,0)),h(i+vec3(1,1,0)),f.x),f.y),mix(mix(h(i+vec3(0,0,1)),h(i+vec3(1,0,1)),f.x),mix(h(i+vec3(0,1,1)),h(i+vec3(1,1,1)),f.x),f.y),f.z); }
void main(){ vec3 n=normalize(N); float f=1.-abs(n.z);
  float side=gl_FrontFacing?1.:.34;                         // far walls show faintly through near ones
  float a=core+.30*f*f+1.05*pow(f,5.);                      // a ray grazing a bone crosses more of it
  a*=.72+.56*noise(L*grain); o=vec4(vec3(a*side*gain*K),1); }`);
const look = program(gl, FULL_VS, VIDEO_GLSL + `uniform sampler2D bones,near; uniform vec4 rect[${MAXW}]; uniform vec2 fx[${MAXW}]; uniform int count; uniform float full,time,scanY; uniform vec2 size;
uniform vec3 flesh,ink,hot; uniform float invert; in vec2 uv; out vec4 o;
float rnd(vec2 p){ return fract(sin(dot(p,vec2(12.9898,78.233)))*43758.5453); }
void main(){
  vec2 p=vec2(uv.x,1.-uv.y)*size; vec3 cam=camera(uv); float l=dot(cam,vec3(.3,.59,.11)); float in_=0., sweep=0.;
  for(int i=0;i<count;i++){ vec4 r=rect[i]; vec2 d=min(p-r.xy,r.zw-p); float e=min(d.x,d.y); if(e>0.){
      float front=r.y+(r.w-r.y)*fx[i].x; float on=step(p.y,front)*fx[i].y; in_=max(in_,on);
      sweep=max(sweep,exp(-abs(p.y-front)*.09)*step(fx[i].x,.995)*fx[i].y); } }
  float fr=scanY*size.y; in_=max(in_,full*step(p.y,fr)); sweep=max(sweep,full*exp(-abs(p.y-fr)*.07)*step(scanY,.995));
  vec3 base=mix(vec3(l),cam,.86); base*=.8*(1.-.4*pow(length(uv-.5)*1.2,2.6));
  vec2 px=1./size; float gx=dot(camera(uv+vec2(px.x*2.,0))-camera(uv-vec2(px.x*2.,0)),vec3(.33)), gy=dot(camera(uv+vec2(0,px.y*2.))-camera(uv-vec2(0,px.y*2.)),vec3(.33));
  float b=texture(bones,uv).r, g=texture(near,uv).r;
  float d=1.-exp(-(b*1.28+g*.07));
  vec3 ray=flesh*(.08+.42*pow(l,1.2)+min(length(vec2(gx,gy))*1.1,.35));   // soft tissue: a dim, tinted ghost of the picture
  ray=mix(ray,ink,min(d*.92,1.))+hot*smoothstep(.62,1.,d)*.55;
  ray+=(rnd(floor(p*1.3)+floor(time*18.))-.5)*.045; ray*=1.-.05*step(.5,fract(p.y*.25));
  ray=mix(ray,1.-ray,invert);
  o=vec4(mix(base,ray,in_)+hot*sweep*.8+ink*sweep*.25,1); }`);
const LOOKS = {
  violet: { flesh: [.62, .46, .86], ink: [.93, .84, 1], hot: [1, .92, 1], invert: 0, hud: '#efe6ff' },
  film: { flesh: [.50, .55, .60], ink: [.92, .96, 1], hot: [1, 1, 1], invert: 0, hud: '#f2f6fa' },
  thermal: { flesh: [.72, .20, .07], ink: [1, .62, .20], hot: [1, .95, .6], invert: 0, hud: '#ffd9a8' },
  scope: { flesh: [.05, .42, .28], ink: [.42, 1, .70], hot: [.85, 1, .92], invert: 0, hud: '#c3ffdd' },
};
const bloom = new Bloom(gl, hdr, 3), camTex = texture(gl), plain = gl.createVertexArray(); let layer, mesh = null;

fetch(new URL('../assets/bones.bin', import.meta.url)).then(r => { if (!r.ok) throw new Error(r.status); return r.arrayBuffer(); }).then(ab => {
  const n = new DataView(ab).getUint32(0, true), base = 4 + n, out = {};
  for (const h of JSON.parse(new TextDecoder().decode(new Uint8Array(ab, 4, n)))) {
    const vao = gl.createVertexArray(); gl.bindVertexArray(vao);
    const put = (kind, view) => { gl.bindBuffer(kind, gl.createBuffer()); gl.bufferData(kind, view, gl.STATIC_DRAW); };
    put(gl.ARRAY_BUFFER, new Int16Array(ab, base + h.pos, h.verts * 3)); gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 3, gl.SHORT, true, 0, 0);
    put(gl.ARRAY_BUFFER, new Int8Array(ab, base + h.nrm, h.verts * 3)); gl.enableVertexAttribArray(1); gl.vertexAttribPointer(1, 3, gl.BYTE, true, 0, 0);
    put(gl.ELEMENT_ARRAY_BUFFER, new (h.wide ? Uint32Array : Uint16Array)(ab, base + h.idx, h.index));
    out[h.name] = { vao, count: h.index, type: h.wide ? gl.UNSIGNED_INT : gl.UNSIGNED_SHORT, scale: h.scale };
  }
  gl.bindVertexArray(plain); mesh = out;
}).catch(e => { console.error(e); stage.toast('The skeleton could not load. Reload the page to try again.'); });

/** Draws one bone. X, Y, Z are its axes in screen pixels with y up; at is its origin. */
function put(name, X, Y, Z, at, gain = 1, grain = 9, core = .085, deep = 0) {
  const b = mesh[name], s = b.scale, m = [X, Y, Z].flatMap(v => [v[0] * s, v[1] * s, v[2] * s]);
  const inv = [X, Y, Z].flatMap(v => { const k = 1 / (dot(v, v) || 1), q = len(X); return [v[0] * k * q, v[1] * k * q, v[2] * k * q]; });
  gl.uniformMatrix3fv(bone.u.m, false, m); gl.uniformMatrix3fv(bone.u.nm, false, inv);
  gl.uniform3f(bone.u.at, at[0], at[1], at[2]); gl.uniform1f(bone.u.gain, gain); gl.uniform1f(bone.u.grain, grain); gl.uniform1f(bone.u.core, core); gl.uniform1f(bone.u.deep, deep);
  gl.bindVertexArray(b.vao); gl.drawElements(gl.TRIANGLES, b.count, b.type, 0);
}

let H = 1;
const up3 = p => [p[0], H - p[1], p[2]];
function skull(f) {
  const { right: R, up: U, fwd: Z, cm } = f, X = mul(R, cm), Y = mul(U, cm), F = mul(Z, cm);
  const world = (x, y, z) => add(add(mul(X, x), mul(Y, y)), mul(F, z));
  const o = sub(up3(f.eyes), world(0, 0, 5.2));
  put('cranium', X, Y, F, o, 1.05, 26, .085, 10 * cm); put('teethU', X, Y, F, o, .95, 14, .3, 9 * cm);
  // the jaw swings on its hinge, just in front of the ears
  const a = clamp(f.jaw / 9.2, 0, .55), c = Math.cos(a), s = Math.sin(a);
  const Y2 = add(mul(Y, c), mul(F, s)), F2 = sub(mul(F, c), mul(Y, s)), hinge = [0, -2, -.6];
  const h = add(o, world(...hinge));
  const j = sub(h, add(mul(Y2, hinge[1]), mul(F2, hinge[2])));
  put('mandible', X, Y2, F2, j, 1.1, 20, .1, 10 * cm); put('teethL', X, Y2, F2, j, .95, 14, .3, 9 * cm);
  // the neck follows the head only part of the way
  const nu = norm(mix(U, [0, 1, 0], .65)), nr = norm(sub(mix(R, [1, 0, 0], .45), mul(nu, dot(mix(R, [1, 0, 0], .45), nu)))), nz = cross(nr, nu);
  const top = add(o, world(0, -4.6, -3.6));
  put('spine', mul(nr, cm), mul(nu, cm), mul(nz, cm), sub(top, mul(add(mul(nu, -4.6), mul(nz, -3.6)), cm)), .55, 16);
}
const CHAINS = [[1, 2, 3, 4], [5, 6, 7, 8], [9, 10, 11, 12], [13, 14, 15, 16], [17, 18, 19, 20]], WIDE = [1.12, 1.02, 1.04, .97, .86];
function handBones(h) {
  const p = h.pts.map(up3), P = h.palm, side = [h.side[0], -h.side[1], h.side[2]], up = [h.up[0], -h.up[1], h.up[2]], nrm = norm(cross(side, up));
  const seg = (name, a, b, w, face = nrm, gain = 1.25) => {
    const d = sub(b, a), l = len(d); if (l < 1) return;
    const Y = mul(d, 1 / l); let Z = sub(face, mul(Y, dot(face, Y)));
    if (len(Z) < .2) Z = sub(up, mul(Y, dot(up, Y))); Z = norm(Z);
    put(name, mul(cross(Y, Z), w), d, mul(Z, w), a, gain, 11, .17);
  };
  CHAINS.forEach((c, i) => {
    const k = WIDE[i] * P * 1.2, q = c.map(j => p[j]);
    if (i === 0) {
      const face = norm(add(side, mul(nrm, .5)));
      seg('metacarpal', mix(q[0], q[1], .04), mix(q[0], q[1], .96), .62 * k, face);
      seg('phalanx', mix(q[1], q[2], .04), mix(q[1], q[2], .96), .5 * k, face);
      seg('tip', mix(q[2], q[3], .04), mix(q[2], q[3], .84), .46 * k, face);
    } else {
      seg('metacarpal', mix(p[0], q[0], .36), mix(p[0], q[0], .975), .62 * k);
      seg('phalanx', mix(q[0], q[1], .035), mix(q[0], q[1], .965), .5 * k);
      seg('phalanx', mix(q[1], q[2], .045), mix(q[1], q[2], .955), .43 * k);
      seg('tip', mix(q[2], q[3], .05), mix(q[2], q[3], .86), .4 * k);
    }
  });
  const at = (s, u) => add(p[0], add(mul(side, s * P), mul(up, u * P)));
  [[.235, .27, .2, .4], [.115, .285, .165, .1], [0, .27, .21, 0], [-.145, .25, .2, -.2], [.15, .125, .215, .7], [.0, .1, .19, .1], [-.13, .115, .165, -.3], [-.2, .13, .1, 0]].forEach(([s, u, r, a], i) => {
    const c = Math.cos(a), n = Math.sin(a), k = r * P, X = add(mul(side, c), mul(up, n)), Y = sub(mul(up, c), mul(side, n));
    put('carpal', mul(X, k), mul(Y, k * (i === 2 ? 1.25 : 1)), mul(nrm, k), at(s, u), .95, 5, .13);
  });
  for (const [s, w, u] of [[.12, 2.7, .02], [-.15, 2.0, 0]]) { const a = at(s, u), b = at(s * 1.2, -2.6); seg('forearm', a, b, w * P, nrm, .75); }
}

// ---------- windows ----------
let windows = [], theme = 'violet', scan = { on: false, y: 0, a: 0 }, bothFists = 0; const grabs = new Map();
const box = w => [Math.min(w.x1, w.x2), Math.min(w.y1, w.y2), Math.max(w.x1, w.x2), Math.max(w.y1, w.y2)];
function press(id, x, y, reach) {
  for (const w of [...windows].reverse()) {
    if (w.gone || w.fling) continue;
    const [a, b, c, d] = box(w); Object.assign(w, { x1: a, y1: b, x2: c, y2: d });
    for (const [cx, cy, kx, ky] of [[a, b, 'x1', 'y1'], [c, b, 'x2', 'y1'], [a, d, 'x1', 'y2'], [c, d, 'x2', 'y2']])
      if (Math.hypot(cx - x, cy - y) < reach) return void grabs.set(id, { w, kx, ky, dx: cx - x, dy: cy - y, x, y, vx: 0, vy: 0 });
    if (x > a && x < c && y > b && y < d) return void grabs.set(id, { w, move: true, x, y, vx: 0, vy: 0 });
  }
  const open = windows.filter(w => !w.gone); if (open.length >= MAXW - 1) open[0].gone = true;
  const w = { x1: x, y1: y, x2: x, y2: y, reveal: 0, alpha: 1, fresh: true, vx: 0, vy: 0 };
  windows.push(w); grabs.set(id, { w, kx: 'x2', ky: 'y2', dx: 0, dy: 0, x, y, vx: 0, vy: 0, making: true });
}
function drag(id, x, y, dt) {
  const g = grabs.get(id); if (!g) return;
  const dx = x - g.x, dy = y - g.y, k = 1 - Math.exp(-dt * 18); g.vx += (dx / dt - g.vx) * k; g.vy += (dy / dt - g.vy) * k; g.x = x; g.y = y;
  if (g.move) { g.w.x1 += dx; g.w.x2 += dx; g.w.y1 += dy; g.w.y2 += dy; } else { g.w[g.kx] = x + g.dx; g.w[g.ky] = y + g.dy; }
}
function release(id, view) {
  const g = grabs.get(id); if (!g) return; grabs.delete(id);
  const [a, b, c, d] = box(g.w); g.w.fresh = false;
  if (c - a < MIN || d - b < MIN * .6) { g.w.gone = true; return; }
  if (g.move && Math.hypot(g.vx, g.vy) > view.W * .95) Object.assign(g.w, { fling: true, vx: g.vx, vy: g.vy });
}
const clear = () => { windows.forEach(w => { w.gone = true; }); grabs.clear(); };
const setScan = on => { if (on && scan.a < .05) scan.y = 0; scan.on = on; stage.toast(on ? 'Full scan on' : 'Full scan off'); };

// ---------- each frame ----------
function frame({ hands, face, source, dt, time, view, live }) {
  H = view.H;
  const held = new Set();
  for (const h of hands) {
    const id = 'h' + h.id;
    if (h.pinching && !h.fist) { held.add(id); if (grabs.has(id)) drag(id, h.pinch[0], h.pinch[1], dt); else press(id, h.pinch[0], h.pinch[1], Math.max(26, h.palm * .3)); }
  }
  for (const id of [...grabs.keys()]) if (id[0] === 'h' && !held.has(id)) release(id, view);
  if (live && hands.length === 2 && hands.every(h => h.fist)) { bothFists += dt; if (bothFists > .8 && bothFists < 90) { bothFists = 99; setScan(!scan.on); } } else bothFists = 0;

  for (const w of windows) {
    w.reveal = Math.min(1, w.reveal + dt * 1.9);
    if (w.fling) { for (const k of ['x1', 'x2']) w[k] += w.vx * dt; for (const k of ['y1', 'y2']) w[k] += w.vy * dt; const [a, b, c, d] = box(w); if (c < 0 || a > view.W || d < 0 || b > view.H) w.alpha = 0; }
    if (w.gone) w.alpha -= dt * 6;
  }
  windows = windows.filter(w => w.alpha > 0);
  scan.a = clamp(scan.a + (scan.on ? dt * 8 : -dt * 4)); if (scan.on) scan.y = Math.min(1, scan.y + dt * .75);

  drawTo(gl, layer); gl.clearColor(0, 0, 0, 1); gl.clear(gl.COLOR_BUFFER_BIT);
  if (mesh && (windows.length || scan.a > 0)) {
    gl.useProgram(bone.p); gl.uniform2f(bone.u.size, view.W, view.H); gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE);
    if (face) skull(face); hands.forEach(handBones);
  }
  gl.bindVertexArray(plain);
  const { near } = bloom.run(layer), L = LOOKS[theme];
  uploadVideo(gl, camTex, source);
  drawTo(gl, null); gl.useProgram(look.p);
  bind(gl, 0, layer.tex, look.u.bones); bind(gl, 1, near, look.u.near); bind(gl, 3, camTex, look.u.video);
  const r = new Float32Array(MAXW * 4), fx = new Float32Array(MAXW * 2);
  windows.slice(-MAXW).forEach((w, i) => { r.set(box(w), i * 4); fx.set([w.reveal, clamp(w.alpha)], i * 2); });
  gl.uniform4fv(look.u.rect, r); gl.uniform2fv(look.u.fx, fx); gl.uniform1i(look.u.count, Math.min(MAXW, windows.length));
  gl.uniform4fv(look.u.crop, view.crop); gl.uniform2f(look.u.size, view.W, view.H); gl.uniform1f(look.u.time, time);
  gl.uniform1f(look.u.full, scan.a); gl.uniform1f(look.u.scanY, scan.y); gl.uniform1f(look.u.invert, L.invert);
  for (const k of ['flesh', 'ink', 'hot']) gl.uniform3fv(look.u[k], L[k]);
  gl.drawArrays(gl.TRIANGLES, 0, 3);
  overlay({ hands, face, view, time, live, L });
}

const deg = r => { const d = Math.round(r * 57.2958); return (d < 0 ? '−' : '+') + String(Math.abs(d)).padStart(2, '0') + '°'; };
function overlay({ hands, face, view, time, live, L }) {
  const g = hud; g.setTransform(view.dpr, 0, 0, view.dpr, 0, 0); g.clearRect(0, 0, view.W, view.H);
  g.strokeStyle = g.fillStyle = L.hud; g.lineCap = 'butt';
  const active = [...grabs.values()].pop()?.w || windows.filter(w => !w.gone && !w.fling).pop();
  for (const w of windows) {
    const [a, b, c, d] = box(w); g.globalAlpha = clamp(w.alpha) * .8; g.lineWidth = 1; g.strokeRect(a + .5, b + .5, c - a, d - b);
    g.beginPath();   // ruler ticks along every edge
    for (let x = a + 12, i = 1; x < c - 4; x += 12, i++) { const t = i % 5 ? 4 : 8; g.moveTo(x, b); g.lineTo(x, b + t); g.moveTo(x, d); g.lineTo(x, d - t); }
    for (let y = b + 12, i = 1; y < d - 4; y += 12, i++) { const t = i % 5 ? 4 : 8; g.moveTo(a, y); g.lineTo(a + t, y); g.moveTo(c, y); g.lineTo(c - t, y); }
    g.globalAlpha *= .6; g.stroke();
    g.globalAlpha = clamp(w.alpha); g.lineWidth = 3; const s = Math.min(18, (c - a) / 3, (d - b) / 3), m = 5;
    g.beginPath(); for (const [x, y, i, j] of [[a - m, b - m, 1, 1], [c + m, b - m, -1, 1], [a - m, d + m, 1, -1], [c + m, d + m, -1, -1]]) { g.moveTo(x + i * s, y); g.lineTo(x, y); g.lineTo(x, y + j * s); } g.stroke();
  }
  g.globalAlpha = 1;
  if (active && view.W > 560) {
    const [a, b, c, d] = box(active), rows = [];
    if (face) rows.push(['yaw', deg(face.yaw)], ['pitch', deg(face.pitch)], ['roll', deg(face.roll)], ['jaw', Math.round(clamp(face.jaw / 4.5) * 100) + '%']);
    rows.push(['hands', String(hands.length)], ['size', `${Math.round(c - a)}×${Math.round(d - b)}`]);
    const wide = 112, x = c + 20 + wide < view.W ? c + 20 : a - 20 - wide > 0 ? a - 20 - wide : null;
    if (x !== null) {
      const y = clamp(b, 60, view.H - 200); g.lineWidth = 1.2; g.beginPath();
      for (let i = 0; i <= wide; i += 2) { const v = Math.sin(i * .22 + time * 7) * 3 * (1 + (active.fling ? 1 : 0)) + Math.sin(i * .61 - time * 5) * 2; g[i ? 'lineTo' : 'moveTo'](x + i, y + v); } g.stroke();
      g.font = '400 11px Martian, monospace'; g.shadowColor = '#000'; g.shadowBlur = 5;
      rows.forEach(([k, v], i) => { const yy = y + 24 + i * 17; g.textAlign = 'left'; g.fillText(k, x, yy); g.textAlign = 'right'; g.fillText(v, x + wide, yy); }); g.textAlign = 'left'; g.shadowBlur = 0;
    }
  }
  if (face && live) {   // tracking points on the face
    const p = face.p; g.globalAlpha = .75; g.lineWidth = 1; const sq = q => g.strokeRect(q[0] - 3.5, q[1] - 3.5, 7, 7);
    [p.eyeR, p.eyeL, p.nose, p.mouthR, p.mouthL, p.chin, p.brow].forEach(sq);
    g.setLineDash([2, 6]); g.beginPath(); g.moveTo(p.brow[0], p.brow[1]); g.lineTo(p.chin[0], p.chin[1]); g.stroke(); g.setLineDash([]); g.globalAlpha = 1;
  }
  for (const h of hands) if (h.gap < .75 && !h.fist) {   // the ring closes as your fingers meet
    g.lineWidth = h.pinching ? 2.5 : 1.3; g.beginPath(); g.arc(h.pinch[0], h.pinch[1], h.pinching ? 7 : 8 + (h.gap - .25) * 46, 0, 7); g.stroke();
  }
  if (live && !windows.length && !scan.on) { g.font = '500 17px Instrument, sans-serif'; g.textAlign = 'center'; g.shadowColor = '#000'; g.shadowBlur = 8; g.fillStyle = '#fff'; g.fillText(hands.length ? 'Pinch and drag to open a window' : 'Raise a hand', view.W / 2, view.H - 150); g.shadowBlur = 0; g.textAlign = 'left'; }
}

// ---------- mouse and touch ----------
const cv = document.querySelector('#gl'); let lastMove = 0, userActed = false;
cv.addEventListener('pointerdown', e => { userActed = true; cv.setPointerCapture(e.pointerId); lastMove = performance.now(); press('p' + e.pointerId, e.clientX, e.clientY, 26); });
cv.addEventListener('pointermove', e => { const n = performance.now(); drag('p' + e.pointerId, e.clientX, e.clientY, Math.max(.004, (n - lastMove) / 1000)); lastMove = n; });
for (const t of ['pointerup', 'pointercancel']) cv.addEventListener(t, e => release('p' + e.pointerId, stage.view));

// ---------- demo performer: draws a window over the face, then one over the hand ----------
const io = t => t * t * (3 - 2 * t), step = (t, a, b) => io(clamp((t - a) / (b - a)));
let loops = 0;
function demo(t, { W, H }) {
  const wide = W > H, T = 15, u = t % T;
  const cm = Math.min(W * (wide ? .02 : .034), H * .0195), s = cm * 8.6;
  const f = [W * (wide ? .4 : .46), H * .4];
  if ((t / T | 0) > loops) { loops = t / T | 0; if (!userActed) clear(); }
  const face = makeFace({ x: f[0] + Math.sin(t * .5) * cm, y: f[1], cm, yaw: Math.sin(t * .75) * .55, pitch: Math.sin(t * .5) * .12, roll: Math.sin(t * .6) * .1, jaw: Math.max(0, Math.sin(t * 1.7)) ** 3 * 2.6 });
  // where the pinch goes: first window, then a second one lower right
  const A = [f[0] - 9.5 * cm, f[1] - 9.5 * cm], B = [f[0] + 10 * cm, f[1] + 13.5 * cm], C = [W * (wide ? .6 : .5), H * (wide ? .3 : .62)], D = [W * (wide ? .86 : .95), H * (wide ? .66 : .82)], rest = [W * (wide ? .73 : .74), H * (wide ? .5 : .72)];
  const path = [[0, rest], [.8, A], [1.2, A], [2.8, B], [3.2, B], [4.4, C], [4.8, C], [6, D], [6.4, D], [7.4, rest], [T, rest]];
  let i = 0; while (i < path.length - 2 && u > path[i + 1][0]) i++;
  const k = step(u, path[i][0], path[i + 1][0]), at = [0, 1].map(j => path[i][1][j] + (path[i + 1][1][j] - path[i][1][j]) * k);
  const pin = userActed ? 0 : Math.max(step(u, .8, 1.1) - step(u, 2.8, 3.1), step(u, 4.4, 4.7) - step(u, 6, 6.3));
  const show = step(u, 6.6, 7.6), pose = { id: 1, size: s, open: [1, 1, 1, 1, 1].map((v, j) => 1 - .55 * show * Math.max(0, Math.sin(t * 1.6 - j * .5))), pinch: Math.max(pin, .55 * (1 - show)), roll: .1 + Math.sin(t * .8) * .16, yaw: Math.sin(t * .9) * .4 * show };
  const o = makeHand({ ...pose, x: 0, y: 0 }), off = mix(o.pinch, o.center, show);
  const hand = makeHand({ ...pose, x: at[0] - off[0], y: at[1] - off[1] }); hand.pinching = pin > .8;
  return { face, hands: [hand] };
}

const modes = [...document.querySelectorAll('[data-mode]')];
modes.forEach(b => b.onclick = () => { theme = b.dataset.mode; modes.forEach(m => m.setAttribute('aria-pressed', m === b)); });
const stage = startStage({
  name: 'bonecam', face: true, demoTip: 'Drag anywhere to open an X-ray window', frame, demo,
  resize(v) { layer?.free(); layer = target(gl, hdr, v.W * v.dpr, v.H * v.dpr); bloom.resize(layer.w, layer.h); },
  reset() { clear(); userActed = false; },
  status(s) { document.querySelector('#status').textContent = Math.round(s.fps) + ' fps'; },
  actions: { clear }, key(k) { if (k === 'c') clear(); if (k === 's') setScan(!scan.on); },
});
