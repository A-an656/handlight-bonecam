// Hand and face tracking. Everything runs on the device; no frame is uploaded.
import { HandLandmarker, FaceLandmarker } from '../vendor/vision_bundle.mjs';
import { isSoftware } from './gl.js?v=5';
import { getFile, progress } from './files.js?v=5';

export const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
export const add = (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
export const mul = (a, k) => [a[0] * k, a[1] * k, a[2] * k];
export const mix = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
export const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
export const len = a => Math.hypot(a[0], a[1], a[2]);
export const dist = (a, b) => len(sub(a, b));
export const norm = a => mul(a, 1 / (len(a) || 1));
export const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
export const clamp = (x, a = 0, b = 1) => Math.min(b, Math.max(a, x));

/** One Euro filter: steady when still, no lag when moving fast. */
class Smooth {
  constructor(n, cut, beta) { this.x = null; this.v = new Float32Array(n); this.cut = cut; this.beta = beta; }
  next(p, dt, unit) {
    if (!this.x) return (this.x = Float32Array.from(p));
    const a = c => 1 / (1 + 1 / (2 * Math.PI * c * dt)), av = a(1);
    for (let i = 0; i < p.length; i++) {
      this.v[i] += av * ((p[i] - this.x[i]) / dt - this.v[i]);
      this.x[i] += a(this.cut + this.beta * Math.abs(this.v[i]) / unit) * (p[i] - this.x[i]);
    }
    return this.x;
  }
}
const unflat = f => Array.from({ length: f.length / 3 }, (_, i) => [f[i * 3], f[i * 3 + 1], f[i * 3 + 2]]);

/** Turns 21 points (screen px, z towards the viewer) into gestures. */
export function readHand(id, pts, wasPinching = false) {
  const palm = (dist(pts[0], pts[9]) + dist(pts[0], pts[5]) + dist(pts[5], pts[17]) * 1.35) / 3;
  const ext = [dist(pts[4], pts[17]) > dist(pts[3], pts[17]) * 1.06 && dist(pts[4], pts[5]) > palm * .52];
  for (const m of [5, 9, 13, 17]) ext.push(dist(pts[m + 3], pts[0]) > dist(pts[m + 1], pts[0]) * 1.12);
  const gap = dist(pts[4], pts[8]) / palm;
  const up = norm(sub(pts[9], pts[0]));
  let side = sub(pts[5], pts[17]);
  side = norm(sub(side, mul(up, dot(side, up))));
  const heart = mix(pts[0], pts[9], .62);
  return {
    id, pts, palm, ext, gap, up, side, normal: cross(side, up),
    fingers: ext.filter(Boolean).length,
    fist: [8, 12, 16, 20].every(i => dist(pts[i], heart) < palm * .8), // a pinch keeps the index tip further out
    pinching: gap < (wasPinching ? .42 : .27),
    pinch: mix(pts[4], pts[8], .5),
    center: mix(pts[0], pts[9], .55),
  };
}

// Face mesh points used: outer eyes, brow centre, chin, inner lips, cheeks, mouth corners, nose tip
const F = { eyeR: 33, eyeL: 263, brow: 9, chin: 152, lipU: 13, lipD: 14, cheekR: 234, cheekL: 454, mouthR: 61, mouthL: 291, nose: 4,
  innerR: 133, innerL: 362, irisR: 468, irisL: 473 };
const FK = Object.keys(F);

/** Head pose from named face points. Axes are [right, up, towards viewer] with y up. */
export function readFace(p, flipped) {
  const v = a => [a[0], -a[1], a[2]];
  let right = sub(v(p.eyeR), v(p.eyeL));
  if (!flipped) right = mul(right, -1);
  const eye = len(right), wide = dist(p.cheekR, p.cheekL);
  const eyes = mix(p.eyeR, p.eyeL, .5);
  right = norm(right);
  let up = sub(v(p.brow), v(p.chin));
  up = norm(sub(up, mul(right, dot(up, right))));
  const cm = (eye / 8.9 + wide / 15.3) * .52;
  const fwd = cross(right, up);
  // where the eyes look: how far each iris sits from the middle of its eye
  let gaze = [0, 0];
  if (p.irisR) for (const [iris, a, b] of [[p.irisR, p.eyeR, p.innerR], [p.irisL, p.eyeL, p.innerL]]) {
    const d = sub(v(iris), mix(v(a), v(b), .5)), w = dist(a, b) * .5 || 1;
    gaze = [gaze[0] + clamp(dot(d, right) / w, -.7, .7) * .5, gaze[1] + clamp(dot(d, up) / w - .06, -.5, .5) * .5];
  }
  return {
    p, right, up, fwd, cm, eyes, gaze,
    jaw: Math.max(0, dist(p.lipU, p.lipD) / cm - .7),
    yaw: Math.asin(clamp(fwd[0], -1, 1)), pitch: Math.asin(clamp(fwd[1], -1, 1)), roll: Math.atan2(right[1], right[0]),
  };
}

export class Tracker {
  constructor({ face = false } = {}) { this.wantFace = face; this.tracks = []; this.nextId = 1; this.faceTrack = null; this.last = -1; this.errors = 0; }

  get files() { return ['engine', 'loader', 'hand', ...(this.wantFace ? ['face'] : [])]; }
  get ready() { return !!this.hand && (!this.wantFace || !!this.face); }
  progress() { return progress(this.files); }
  /** Starts the downloads early, so tapping the camera button has less to wait for. */
  preload() { this.files.forEach(f => getFile(f).catch(() => {})); }

  /** Prepares tracking. Hands start working as soon as their model is ready, before the face. */
  load() { return this.loading ||= this.start().finally(() => { this.loading = null; }); }
  async start() {
    const [engine, loader] = await Promise.all(this.files.map(getFile));
    // iPhones and iPads take very long to start the GPU path; the processor starts at once and is quick enough.
    // Software-only graphics give wrong answers on the GPU path, so those machines use the processor too.
    const apple = /iPhone|iPad|iPod/.test(navigator.userAgent) || (/Mac/.test(navigator.userAgent) && navigator.maxTouchPoints > 1);
    const gl = apple ? null : document.createElement('canvas').getContext('webgl2'), cpu = apple || this.noGpu || isSoftware(gl);
    gl?.getExtension('WEBGL_lose_context')?.loseContext();
    const files = { wasmLoaderPath: URL.createObjectURL(loader), wasmBinaryPath: URL.createObjectURL(engine) };
    const make = async (Kind, name, opts) => {
      const model = new Uint8Array(await (await getFile(name)).arrayBuffer()); let err;
      for (const delegate of cpu ? ['CPU'] : ['GPU', 'CPU']) {
        try { return await Kind.createFromOptions(files, { baseOptions: { modelAssetBuffer: model.slice(), delegate }, runningMode: 'VIDEO', ...opts }); }
        catch (e) { err = e; console.warn(name, delegate, e); }
      }
      throw err;
    };
    const breathe = () => new Promise(r => setTimeout(r, 60));   // lets the camera picture draw between heavy steps
    try {
      await breathe();
      this.hand ||= await make(HandLandmarker, 'hand', { numHands: 2, minHandDetectionConfidence: .55, minHandPresenceConfidence: .55, minTrackingConfidence: .5 });
      await breathe();
      if (this.wantFace) this.face ||= await make(FaceLandmarker, 'face', { numFaces: 1 });
    } finally { Object.values(files).forEach(u => URL.revokeObjectURL(u)); }
  }

  /** view: { W, H, vw, vh, scale, ox, oy, mirror } from the stage. */
  update(video, now, view) {
    if ((!this.hand && !this.face) || video.readyState < 2 || video.currentTime === this.last) return this.result(now);
    this.last = video.currentTime;
    const dt = clamp((now - (this.when || now - 33)) / 1000, .004, .2); this.when = now;
    const w = view.vw * view.scale, h = view.vh * view.scale;
    const px = l => { const x = view.ox + l.x * w; return [view.mirror ? view.W - x : x, view.oy + l.y * h, -l.z * w]; };

    // hands and face take turns when both together would be too slow
    const t0 = performance.now(); this.turn = !this.turn;
    const both = !(this.hand && this.face) || (this.cost || 0) < 24, doHand = this.hand && (both || this.turn), doFace = this.face && (both || !this.turn);
    let found = [], faces = [];
    try {
      if (doHand) found = this.hand.detectForVideo(video, now).landmarks.map(l => l.map(px));
      if (doFace) faces = this.face.detectForVideo(video, now).faceLandmarks;
      this.errors = 0;
    } catch (e) {
      console.warn(e);
      if (++this.errors === 4 && !this.noGpu) { this.noGpu = true; this.hand = this.face = null; this.load().catch(() => {}); }
      return this.result(now);
    }
    const spent = (performance.now() - t0) * (both ? 1 : 2); this.cost = (this.cost || spent) + (spent - (this.cost || spent)) * .1;
    const free = new Set(this.tracks);
    for (const pts of found) {
      const size = dist(pts[0], pts[9]) || 1;
      let best = null, bd = size * 2.6;
      for (const t of free) { const d = Math.hypot(t.hand.pts[9][0] - pts[9][0], t.hand.pts[9][1] - pts[9][1]); if (d < bd) { bd = d; best = t; } }
      if (best) free.delete(best);
      else this.tracks.push(best = { id: this.nextId++, f: new Smooth(63, 2.2, 1.6), hand: null });
      best.hand = readHand(best.id, unflat(best.f.next(pts.flat(), dt, size)), best.hand?.pinching);
      best.seen = now;
    }
    {
      const lm = faces[0];
      if (lm) {
        const raw = FK.map(k => px(lm[F[k]] || lm[F.nose]));
        this.faceTrack ||= { f: new Smooth(FK.length * 3, 1.6, 1.8) };
        const s = unflat(this.faceTrack.f.next(raw.flat(), dt, dist(raw[0], raw[1])));
        this.faceTrack.face = readFace(Object.fromEntries(FK.map((k, i) => [k, s[i]])), view.mirror);
        this.faceTrack.seen = now;
      }
    }
    return this.result(now);
  }

  result(now) {
    this.tracks = this.tracks.filter(t => now - t.seen < 260);
    if (this.faceTrack && now - this.faceTrack.seen > 400) this.faceTrack = null;
    return { hands: this.tracks.map(t => t.hand), face: this.faceTrack?.face || null };
  }
  reset() { this.tracks = []; this.faceTrack = null; this.last = -1; }
}
