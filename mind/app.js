import { startStage } from '../shared/stage.js?v=5';
import { createGL, program, target, texture, FULL_VS, Bloom, VIDEO_GLSL, uploadVideo, bind, drawTo } from '../shared/gl.js?v=5';
import { clamp, sub, add, mul, dot, len } from '../shared/tracker.js?v=5';
import { loadMeshes } from '../shared/mesh.js?v=5';
import { headFrame, skull, handBones } from '../shared/skeleton.js?v=5';
import { makeHand, makeFace } from '../shared/demo.js?v=5';

const { gl, hdr } = createGL(document.querySelector('#gl'));
const hud = document.querySelector('#hud').getContext('2d');
const BONE = 0, BRAIN = 1, VESSEL = 2, EYE = 3, SKIN = 4;

// ---------- anatomy ----------
const body = program(gl, `layout(location=0) in vec3 p; layout(location=1) in vec4 n; uniform mat3 m,nm; uniform vec3 at; uniform vec2 size; uniform float deep,scale;
out vec3 N; out vec3 L; out float K; out float T;
void main(){ vec3 q=m*p+at; N=nm*n.xyz; L=p*scale; T=n.w; K=deep>0.?mix(.2,1.15,smoothstep(-.45,.65,(q.z-at.z)/deep)):1.; gl_Position=vec4(q.xy/size*2.-1.,0,1); }`,
  `in vec3 N; in vec3 L; in float K; in float T; uniform int kind; uniform vec3 tint; uniform float gain,grain,core,time,alive,top; out vec4 o;
float h(vec3 p){ p=fract(p*.3183+.1); p*=17.; return fract(p.x*p.y*p.z*(p.x+p.y+p.z)); }
float noise(vec3 x){ vec3 i=floor(x),f=fract(x); f=f*f*(3.-2.*f);
  return mix(mix(mix(h(i),h(i+vec3(1,0,0)),f.x),mix(h(i+vec3(0,1,0)),h(i+vec3(1,1,0)),f.x),f.y),mix(mix(h(i+vec3(0,0,1)),h(i+vec3(1,0,1)),f.x),mix(h(i+vec3(0,1,1)),h(i+vec3(1,1,1)),f.x),f.y),f.z); }
float beat(){ float t=fract(time*1.15); return exp(-t*7.)+.55*exp(-abs(t-.28)*16.); }
void main(){
  vec3 n=normalize(N); float f=1.-abs(n.z), side=gl_FrontFacing?1.:.34; vec3 c=tint; float a=0.;
  if(kind==${BONE}){
    a=core+.30*f*f+1.05*pow(f,5.); a*=(.72+.56*noise(L*grain))*side*gain*K;
    a*=mix(1.,top,smoothstep(.6,3.2,L.y));                       // the crown fades so the brain can show
  } else if(kind==${BRAIN}){
    if(!gl_FrontFacing) discard;
    c=mix(vec3(.62,.05,.30),vec3(1.,.34,.52),f); a=(.20+.62*f*f+.75*pow(f,4.))*K;
    float w=noise(L*.55+vec3(0,0,time*.35)), run=noise(L*1.5-vec3(time*.9,time*.5,time*1.3));   // thoughts: waves that light up patches
    float s=smoothstep(.60,.86,run)*smoothstep(.42-.22*alive,.78,w)*(.35+1.5*alive);
    c=mix(c,vec3(1.,.72,.42),min(s,1.)); a=a*(1.+.10*beat())+s*(.35+f)*.8; a*=gain;
  } else if(kind==${VESSEL}){
    float t=fract(T*3.-time*1.15), pulse=exp(-t*9.)*step(.001,T);
    a=(.42+.5*(1.-f))*K*side*gain*(1.+1.1*pulse); c=mix(c,vec3(1.,.85,.75),pulse*.45);
    a*=smoothstep(-17.,-11.,L.y);
  } else if(kind==${EYE}){
    vec3 d=normalize(L); float r=acos(clamp(d.z,-1.,1.)), an=atan(d.y,d.x);
    float iris=smoothstep(.20,.24,r)*(1.-smoothstep(.50,.56,r)), ray=.6+.4*sin(an*34.+sin(an*9.)*2.);
    a=(.05+.55*pow(f,3.))*side; vec3 w=vec3(.75,.88,1.); c=w;
    if(gl_FrontFacing){ float k=iris*ray*1.25+.8*exp(-abs(r-.53)*30.); c=mix(w,tint,clamp(k,0.,1.)); a+=k; }
    a*=gain;
  } else {
    float neck=smoothstep(-13.5,-8.5,L.y);                        // the head outline also marks what gets darkened
    if(!gl_FrontFacing) discard;
    a=(.02+.85*pow(f,3.2)+.8*pow(f,9.))*neck*gain; o=vec4(c*a,neck); return;
  }
  o=vec4(c*a,0.);
}`);

// joins head and hands, and applies the chosen view (whole, lens, half)
const join = program(gl, FULL_VS, `uniform sampler2D head,hand,cover; uniform vec2 size; uniform vec4 lens[2]; uniform vec4 cut; uniform float whole; in vec2 uv; out vec4 o;
void main(){ vec2 p=vec2(uv.x,1.-uv.y)*size; float show=whole;
  for(int i=0;i<2;i++) show=max(show,lens[i].w*(1.-smoothstep(lens[i].z-3.,lens[i].z+3.,length(p-lens[i].xy))));
  if(cut.w>0.) show=max(show,cut.w*smoothstep(-1.5,1.5,dot(p-cut.xy,vec2(cos(cut.z),sin(cut.z)))));
  vec4 a=texture(head,uv)*show; float c=texture(cover,vec2(uv.x,1.-uv.y)).r; a*=1.-.82*c;
  o=vec4(a.rgb+texture(hand,uv).rgb,min(1.,max(min(a.a,1.),c))); }`);
const final = program(gl, FULL_VS, VIDEO_GLSL + `uniform sampler2D body,near,wide; uniform float strength,ice,time; uniform vec2 size; in vec2 uv; out vec4 o;
float rnd(vec2 p){ return fract(sin(dot(p,vec2(12.9898,78.233)))*43758.5453); }
void main(){
  vec3 cam=camera(uv); float l=dot(cam,vec3(.3,.59,.11)); vec4 b=texture(body,uv); vec3 g=texture(near,uv).rgb;
  vec2 px=1.5/size; float edge=length(vec2(dot(camera(uv+vec2(px.x,0))-camera(uv-vec2(px.x,0)),vec3(.33)),dot(camera(uv+vec2(0,px.y))-camera(uv-vec2(0,px.y)),vec3(.33))));
  vec3 room=cam*(.86-.25*pow(length(uv-.5)*1.2,2.6))+cam*min(texture(wide,uv).rgb*.9,vec3(.6));
  vec3 inside=mix(vec3(.02,.035,.075),vec3(.03,.045,.07),ice)+vec3(.12,.17,.30)*pow(l,1.3)*.8+vec3(.25,.4,.7)*min(edge*.5,.12);
  vec3 e=b.rgb*1.25+g*.16; float k=dot(e,vec3(.4,.4,.35)); e=mix(e,k*vec3(.62,.86,1.15)*1.15,ice);
  float hot=max(e.r,max(e.g,e.b)); e+=max(hot-1.05,0.)*.35;
  vec3 c=mix(room,inside,b.a*(.35+.65*strength)*.96)+(1.-exp(-e*1.3))*(.35+.65*strength);
  c+=(rnd(uv*size+floor(time*18.))-.5)*.03*b.a; o=vec4(c,1); }`);

const bloom = new Bloom(gl, hdr, 5), camTex = texture(gl), coverTex = texture(gl), plain = gl.createVertexArray();
const cover = document.createElement('canvas'), cg = cover.getContext('2d');
let headT, handT, bodyT, mesh = null;
Promise.all([loadMeshes(gl, 'bones.bin'), loadMeshes(gl, 'anatomy.bin')]).then(([a, b]) => { mesh = { ...a, ...b }; })
  .catch(e => { console.error(e); stage.toast('The 3D models could not load. Reload the page to try again.'); });

let paint = { kind: BONE, tint: [1, 1, 1], gain: 1, top: 1 };
function put(name, X, Y, Z, at, gain = 1, grain = 9, core = .085, deep = 0) {
  const b = mesh[name], s = b.scale, u = body.u;
  gl.uniformMatrix3fv(u.m, false, [X, Y, Z].flatMap(v => mul(v, s)));
  gl.uniformMatrix3fv(u.nm, false, [X, Y, Z].flatMap(v => mul(v, len(X) / (dot(v, v) || 1))));
  gl.uniform3fv(u.at, at); gl.uniform1i(u.kind, paint.kind); gl.uniform3fv(u.tint, paint.tint);
  gl.uniform1f(u.gain, gain * paint.gain); gl.uniform1f(u.top, name === 'cranium' ? paint.top : 1); gl.uniform1f(u.scale, s);
  gl.uniform1f(u.grain, grain); gl.uniform1f(u.core, core); gl.uniform1f(u.deep, deep);
  gl.bindVertexArray(b.vao); gl.drawElements(gl.TRIANGLES, b.count, b.type, 0);
}

// ---------- settings ----------
const PRESETS = {
  all: { skull: 1, brain: 1, vessels: 1, eyes: 1 }, skull: { skull: 1, brain: 0, vessels: 0, eyes: 0 },
  brain: { skull: 0, brain: 1, vessels: 0, eyes: 1 }, vessels: { skull: 0, brain: 0, vessels: 1, eyes: 1 },
};
const VIEWS = { full: 'Whole head', lens: 'Lens: point with a finger', half: 'Half and half' };
const KEY = 'mindcam-settings';
const set = { ...PRESETS.all, hands: 1, labels: 1, reveal: 'full', look: 'glow', strength: .92, size: 1, height: 0 };
try { const old = JSON.parse(localStorage.getItem(KEY) || '{}'); for (const k of ['hands', 'labels', 'look', 'strength', 'size', 'height']) if (typeof old[k] === typeof set[k]) set[k] = old[k]; } catch { /* storage is optional */ }
const amount = { skull: 1, brain: 1, vessels: 1, eyes: 1, hands: 1, labels: 1, full: 1, lens: 0, half: 0, ice: 0 };   // eased versions, so layers fade
let touched = false, alive = 0, lastJaw = 0, seenFace = 0, pointer = null;
const lenses = [[0, 0, 0, 0], [0, 0, 0, 0]];

// ---------- each frame ----------
const FINGERS = [[0, 1, 2, 3, 4], [5, 6, 7, 8], [9, 10, 11, 12], [13, 14, 15, 16], [17, 18, 19, 20]];
function paintCover(hands, view) {   // a soft shape of each hand, used to darken it and to hide the head behind it
  const k = cover.width / view.W; cg.setTransform(1, 0, 0, 1, 0, 0); cg.fillStyle = '#000'; cg.fillRect(0, 0, cover.width, cover.height);
  if (amount.hands < .02) return;
  cg.setTransform(k, 0, 0, k, 0, 0); cg.lineCap = cg.lineJoin = 'round';
  for (const h of hands) {
    const p = h.pts, s = h.palm, d = [p[0][0] - p[9][0], p[0][1] - p[9][1]];
    [[1.35, 60], [1.18, 130], [1, 235]].forEach(([w, v]) => {
      const col = `rgb(${v * amount.hands | 0},0,0)`; cg.strokeStyle = cg.fillStyle = col;
      cg.lineWidth = s * .34 * w; cg.beginPath(); [0, 1, 2, 5, 9, 13, 17].forEach((i, n) => cg[n ? 'lineTo' : 'moveTo'](p[i][0], p[i][1])); cg.closePath(); cg.fill(); cg.stroke();
      for (const f of FINGERS) { cg.lineWidth = s * (f[0] === 1 ? .29 : .25) * w; cg.beginPath(); f.forEach((i, n) => cg[n ? 'lineTo' : 'moveTo'](p[i][0], p[i][1])); cg.stroke(); }
      cg.lineWidth = s * .56 * w; cg.beginPath(); cg.moveTo(p[0][0] - d[0] * .15, p[0][1] - d[1] * .15); cg.lineTo(p[0][0] + d[0] * .5, p[0][1] + d[1] * .5); cg.stroke();
    });
  }
}

function frame({ hands, face, source, dt, time, view, live, ready }) {
  if (!live && !touched) autoplay(time);
  const ease = (k, goal, rate = 7) => { amount[k] += (goal - amount[k]) * (1 - Math.exp(-dt * rate)); };
  for (const k of ['skull', 'brain', 'vessels', 'eyes', 'hands', 'labels']) ease(k, set[k] ? 1 : 0);
  for (const k of ['full', 'lens', 'half']) ease(k, set.reveal === k ? 1 : 0, 9);
  ease('ice', set.look === 'ice' ? 1 : 0);
  seenFace += ((face ? 1 : 0) - seenFace) * (1 - Math.exp(-dt * 8));
  if (face) { const v = Math.abs(face.jaw - lastJaw) / dt; lastJaw = face.jaw; alive += (clamp(v / 7) - alive) * (1 - Math.exp(-dt * (v / 7 > alive ? 9 : 1.6))); }

  // the lens follows an index finger, or the pointer
  const tips = hands.map(h => ({ x: h.pts[8][0], y: h.pts[8][1], r: h.palm * clamp(.6 + h.gap * .62, .75, 1.75) }));
  if (pointer && performance.now() - pointer.t < 5000 && (!tips.length || !live)) tips.unshift({ ...pointer, r: Math.min(view.W, view.H) * .2 });
  lenses.forEach((l, i) => {
    const t = tips[i], k = 1 - Math.exp(-dt * 16);
    if (t) { if (l[3] < .03) { l[0] = t.x; l[1] = t.y; l[2] = t.r * .4; } l[0] += (t.x - l[0]) * k; l[1] += (t.y - l[1]) * k; l[2] += (t.r - l[2]) * k * .6; }
    l[3] += ((t ? 1 : 0) * amount.lens - l[3]) * (1 - Math.exp(-dt * 9));
  });

  const H = view.H; let fr = null;
  gl.useProgram(body.p); gl.uniform2f(body.u.size, view.W, H); gl.uniform1f(body.u.time, time); gl.uniform1f(body.u.alive, alive);
  gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE); gl.clearColor(0, 0, 0, 0);
  drawTo(gl, headT); gl.clear(gl.COLOR_BUFFER_BIT);
  if (mesh && face) {
    const f = { ...face, cm: face.cm * set.size }; f.eyes = [face.eyes[0] + face.up[0] * set.height * face.cm, face.eyes[1] - face.up[1] * set.height * face.cm, face.eyes[2]];
    fr = headFrame(f, H); const { X, Y, F, cm, world, o } = fr;
    paint = { kind: SKIN, tint: [.30, .55, 1], gain: .95 }; put('head', X, Y, F, o);
    if (amount.brain > .01) { paint = { kind: BRAIN, tint: [1, .3, .5], gain: amount.brain }; put('brain', X, Y, F, o, .9, 9, 0, 9 * cm); }
    if (amount.vessels > .01) {
      const v = amount.vessels * (1 - .35 * amount.skull * amount.brain);
      paint = { kind: VESSEL, tint: [1, .13, .10], gain: v }; put('artery', X, Y, F, o, 1, 9, 0, 9 * cm);
      paint.tint = [.20, .36, 1]; put('vein', X, Y, F, o, .85, 9, 0, 9 * cm);
    }
    if (amount.eyes > .01) {
      const [gx, gy] = face.gaze, a = gx * .85, b = gy * .8, ca = Math.cos(a), sa = Math.sin(a), cb = Math.cos(b), sb = Math.sin(b), r = 1.22;
      const ez = add(mul(add(mul(X, sa), mul(F, ca)), cb), mul(Y, sb)), ex = sub(mul(X, ca), mul(F, sa)), ey = sub(mul(Y, cb), mul(add(mul(X, sa), mul(F, ca)), sb));
      for (const s of [-1, 1]) { paint = { kind: EYE, tint: [1, .60, .16], gain: amount.eyes }; put('eye', mul(ex, r), mul(ey, r), mul(ez, r), add(o, world(3.2 * s, -.1, 5.3))); }
      paint = { kind: VESSEL, tint: [1, .80, .30], gain: amount.eyes * .55 }; put('nerve', X, Y, F, o, 1, 9, 0, 9 * cm);
    }
    if (amount.skull > .01) { paint = { kind: BONE, tint: [.78, .90, 1], gain: amount.skull * (1 - .22 * amount.brain), top: 1 - .72 * amount.brain }; skull(f, H, put); }
  }
  drawTo(gl, handT); gl.clear(gl.COLOR_BUFFER_BIT);
  if (mesh && amount.hands > .01) { paint = { kind: BONE, tint: [.80, .92, 1], gain: amount.hands * .95, top: 1 }; hands.forEach(h => handBones(h, H, put)); }
  gl.disable(gl.BLEND); gl.bindVertexArray(plain);

  paintCover(hands, view); uploadVideo(gl, coverTex, cover); uploadVideo(gl, camTex, source);
  drawTo(gl, bodyT); gl.useProgram(join.p);
  bind(gl, 0, headT.tex, join.u.head); bind(gl, 1, handT.tex, join.u.hand); bind(gl, 2, coverTex, join.u.cover);
  gl.uniform2f(join.u.size, view.W, H); gl.uniform1f(join.u.whole, amount.full); gl.uniform4fv(join.u.lens, lenses.flat());
  const c = face ? face.eyes : [0, 0, 0], tilt = face ? Math.atan2(-face.right[1], face.right[0]) : 0;
  const mid = face ? [c[0] + face.fwd[0] * face.cm * 3, c[1] - face.fwd[1] * face.cm * 3] : c;
  gl.uniform4f(join.u.cut, mid[0], mid[1], tilt, amount.half);
  gl.drawArrays(gl.TRIANGLES, 0, 3);
  const { near, wide } = bloom.run(bodyT);
  drawTo(gl, null); gl.useProgram(final.p);
  bind(gl, 0, bodyT.tex, final.u.body); bind(gl, 1, near, final.u.near); bind(gl, 2, wide, final.u.wide); bind(gl, 3, camTex, final.u.video);
  gl.uniform4fv(final.u.crop, view.crop); gl.uniform2f(final.u.size, view.W, H); gl.uniform1f(final.u.time, time);
  gl.uniform1f(final.u.strength, set.strength); gl.uniform1f(final.u.ice, amount.ice);
  gl.drawArrays(gl.TRIANGLES, 0, 3);
  overlay({ hands, face, fr, mid, tilt, view, ready });
}

// ---------- labels and guides ----------
const LABELS = [
  ['brain', 'Frontal lobe', 2.6, 7.6, 5.0], ['brain', 'Temporal lobe', -5.0, 2.8, 1.2], ['brain', 'Cerebellum', -2.6, .2, -7.0],
  ['skull', 'Cheekbone', 5.2, -2.2, 5.4], ['skull', 'Upper teeth', -1.6, -6.9, 7.2], ['skull', 'Jawbone', 3.6, -9.6, 4.2],
  ['vessels', 'Temporal artery', 7.0, .4, .8], ['vessels', 'Carotid artery', -3.6, -11, -1.4], ['eyes', 'Iris', -3.2, -.1, 6.4], ['eyes', 'Optic nerve', 2.0, 0, 2.0],
];
function overlay({ hands, face, fr, mid, tilt, view, ready }) {
  const g = hud; g.setTransform(view.dpr, 0, 0, view.dpr, 0, 0); g.clearRect(0, 0, view.W, view.H);
  g.strokeStyle = g.fillStyle = '#eaf3ff'; g.lineWidth = 1;
  const show = amount.labels * amount.full;
  if (fr && show > .05 && view.W > 720) {
    const cm = fr.cm, cx = fr.o[0], gap = 24; g.font = '500 13px Instrument, sans-serif'; g.shadowColor = '#000'; g.shadowBlur = 6;
    for (const side of [-1, 1]) {
      const edge = cx + side * 13 * cm; if (edge < 120 || edge > view.W - 120) continue;
      const rows = LABELS.filter(l => amount[l[0]] > .3).map(l => { const p = add(fr.o, fr.world(l[2], l[3], l[4])); return { l, x: p[0], y: view.H - p[1] }; })
        .filter(r => (r.l[2] > 0 ? 1 : -1) === side).sort((a, b) => a.y - b.y);
      let y = -1e9;
      for (const r of rows) {
        y = Math.max(r.y, y + gap); g.globalAlpha = show * amount[r.l[0]] * .85;
        g.beginPath(); g.moveTo(r.x, r.y); g.lineTo(edge - side * 26, y); g.lineTo(edge, y); g.stroke();
        g.beginPath(); g.arc(r.x, r.y, 2.4, 0, 7); g.fill();
        g.textAlign = side > 0 ? 'left' : 'right'; g.fillText(r.l[1], edge + side * 8, y + 4.5);
      }
    }
    g.shadowBlur = 0; g.textAlign = 'left';
  }
  for (const l of lenses) if (l[3] > .04) {
    g.globalAlpha = l[3] * .9; g.lineWidth = 1.5; g.beginPath(); g.arc(l[0], l[1], l[2], 0, 7); g.stroke();
    g.beginPath(); for (let i = 0; i < 48; i++) { const a = i / 48 * 6.2832, r = l[2] + (i % 4 ? 5 : 9); g.moveTo(l[0] + Math.cos(a) * (l[2] + 2), l[1] + Math.sin(a) * (l[2] + 2)); g.lineTo(l[0] + Math.cos(a) * r, l[1] + Math.sin(a) * r); } g.lineWidth = 1; g.stroke();
  }
  if (face && amount.half > .04) {
    const cm = face.cm, d = [-Math.sin(tilt), Math.cos(tilt)]; g.globalAlpha = amount.half * .85; g.lineWidth = 1.5;
    g.beginPath(); g.moveTo(mid[0] - d[0] * 14 * cm, mid[1] - d[1] * 14 * cm); g.lineTo(mid[0] + d[0] * 13.5 * cm, mid[1] + d[1] * 13.5 * cm); g.stroke();
  }
  g.globalAlpha = 1;
  const tip = !ready ? '' : !face && !hands.length ? 'Look at the camera' : set.reveal === 'lens' && !hands.length ? 'Point at your face with one finger' : '';
  if (tip) { g.font = '500 17px Instrument, sans-serif'; g.textAlign = 'center'; g.shadowColor = '#000'; g.shadowBlur = 8; g.fillStyle = '#fff'; g.fillText(tip, view.W / 2, view.H - 150); g.shadowBlur = 0; g.textAlign = 'left'; }
}

// ---------- demo performer ----------
const LOOP = 24, io = t => t * t * (3 - 2 * t), step = (t, a, b) => io(clamp((t - a) / (b - a)));
function autoplay(t) {
  const u = t % LOOP, name = u < 6 ? 'all' : u < 9 ? 'brain' : u < 12 ? 'vessels' : u < 14.5 ? 'skull' : 'all', view = u > 14.5 && u < 20 ? 'lens' : u >= 20 ? 'half' : 'full';
  if (current !== name) preset(name); if (set.reveal !== view) { set.reveal = view; sync(); }
}
function demo(t, { W, H }) {
  const wide = W > H, u = t % LOOP, cm = Math.min(W * (wide ? .022 : .032), H * .0205), s = cm * 8.2, f = [W * (wide ? .5 : .5), H * (wide ? .42 : .38)];
  const talk = Math.max(0, Math.sin(t * .9)) * (.5 + .5 * Math.sin(t * 9)) * 1.9;
  const face = makeFace({ x: f[0] + Math.sin(t * .5) * cm, y: f[1], cm, yaw: Math.sin(t * .7) * .5, pitch: Math.sin(t * .47) * .12, roll: Math.sin(t * .6) * .09, jaw: talk });
  face.gaze = [Math.sin(t * .7 + 1.2) * .5, Math.sin(t * 1.1) * .25];
  const lens = step(u, 14, 15.2) - step(u, 19.5, 20.5), out = step(u, 20, 20.8) - step(u, 23.4, 24);
  const tip = [f[0] + Math.cos(t * 1.1) * 6.5 * cm, f[1] + (Math.sin(t * 1.7) * 6.5 + 1) * cm], rest = [W * (wide ? .79 : .84), H * (wide ? .66 : .74) + Math.sin(t * 1.2) * 8];
  const o = [1, 1, 1, 1, 1].map((v, j) => mixn(1 - .45 * Math.max(0, Math.sin(t * 1.5 - j * .5)), j === 1 ? 1 : .08, lens));
  const pose = { id: 1, size: s, open: o, roll: .12 - .35 * lens + Math.sin(t * .8) * .1, yaw: Math.sin(t * .9) * .4 * (1 - lens) }, h0 = makeHand({ ...pose, x: 0, y: 0 });
  const x = mixn(rest[0], tip[0] - h0.pts[8][0], lens) + out * W * .3, y = mixn(rest[1], tip[1] - h0.pts[8][1], lens);
  return { face, hands: out > .95 ? [] : [makeHand({ ...pose, x, y })] };
}
const mixn = (a, b, t) => a + (b - a) * t;

// ---------- controls ----------
let current = 'all'; const $$ = s => [...document.querySelectorAll(s)], panel = document.querySelector('#panel');
function save() { try { localStorage.setItem(KEY, JSON.stringify(set)); } catch { /* storage is optional */ } }
function sync() {
  current = Object.keys(PRESETS).find(k => Object.entries(PRESETS[k]).every(([n, v]) => !!set[n] === !!v)) || '';
  $$('[data-mode]').forEach(b => b.setAttribute('aria-pressed', b.dataset.mode === current));
  $$('[data-layer]').forEach(i => { i.checked = !!set[i.dataset.layer]; });
  $$('[data-seg] button').forEach(b => b.setAttribute('aria-pressed', set[b.parentElement.dataset.seg] === b.dataset.v));
  $$('[data-set]').forEach(i => { i.value = set[i.dataset.set]; });
}
const preset = name => { Object.assign(set, PRESETS[name]); sync(); };
const reveal = v => { set.reveal = v; sync(); stage.toast(VIEWS[v]); };
const nextView = () => { touched = true; const k = Object.keys(VIEWS); reveal(k[(k.indexOf(set.reveal) + 1) % k.length]); };
const showPanel = on => { panel.hidden = !on; document.querySelector('[data-do=panel]').setAttribute('aria-expanded', on); };
$$('[data-mode]').forEach(b => { b.onclick = () => { touched = true; preset(b.dataset.mode); }; });
$$('[data-layer]').forEach(i => { i.onchange = () => { touched = true; set[i.dataset.layer] = i.checked ? 1 : 0; sync(); save(); }; });
$$('[data-seg] button').forEach(b => { b.onclick = () => { touched = true; const k = b.parentElement.dataset.seg; if (k === 'reveal') reveal(b.dataset.v); else { set[k] = b.dataset.v; sync(); save(); } }; });
$$('[data-set]').forEach(i => { i.oninput = () => { set[i.dataset.set] = +i.value; save(); }; });
const cv = document.querySelector('#gl');
for (const t of ['pointermove', 'pointerdown']) cv.addEventListener(t, e => { pointer = { x: e.clientX, y: e.clientY, t: performance.now() }; if (t === 'pointerdown') showPanel(false); });

const stage = startStage({
  name: 'mindcam', face: true, demoTip: 'Try Skull, Brain and Vessels below', frame, demo,
  resize(v) {
    for (const t of [headT, handT, bodyT]) t?.free();
    [headT, handT, bodyT] = [0, 0, 0].map(() => target(gl, hdr, v.W * v.gl, v.H * v.gl)); bloom.resize(bodyT.w, bodyT.h);
    cover.width = Math.max(1, Math.round(v.W / 4)); cover.height = Math.max(1, Math.round(v.H / 4));
  },
  reset() { if (!touched) { preset('all'); set.reveal = 'full'; sync(); } touched = true; },
  status(s) { document.querySelector('#status').textContent = Math.round(s.fps) + ' fps'; },
  actions: { reveal: nextView, panel() { showPanel(panel.hidden); } },
  key(k) { const n = Object.keys(PRESETS)[+k - 1]; if (n) { touched = true; preset(n); } if (k === 'l') nextView(); if (k === 'escape') showPanel(false); },
});
sync();
