// Every shape is the same number of short 4D line segments, so any shape can melt into any other.
export const SEGMENTS = 256;
const TAU = Math.PI * 2;

function spread(edges) {
  const L = edges.map(([a, b]) => Math.hypot(...a.map((v, i) => v - b[i])) || 1e-3);
  const total = L.reduce((a, b) => a + b);
  const n = L.map(l => Math.max(1, Math.floor(l / total * SEGMENTS)));
  let left = SEGMENTS - n.reduce((a, b) => a + b);
  while (left !== 0) {
    let k = 0, best = -1;
    for (let i = 0; i < n.length; i++) { const v = left > 0 ? L[i] / n[i] : (n[i] > 1 ? n[i] / L[i] : -1); if (v > best) { best = v; k = i; } }
    n[k] += Math.sign(left); left -= Math.sign(left);
  }
  const out = new Float32Array(SEGMENTS * 8); let o = 0;
  edges.forEach(([a, b], e) => {
    for (let i = 0; i < n[e]; i++) for (const t of [i / n[e], (i + 1) / n[e]]) for (let c = 0; c < 4; c++) out[o++] = a[c] + (b[c] - a[c]) * t;
  });
  return out;
}
const v4 = (x, y, z, w = 0) => [x, y, z, w];
/** Joins every pair of points that sit at the shortest distance from each other. */
function hull(pts) {
  const d = (a, b) => Math.hypot(...a.map((v, i) => v - b[i]));
  let min = 1e9; const e = [];
  pts.forEach((a, i) => pts.forEach((b, j) => { if (j > i) min = Math.min(min, d(a, b)); }));
  pts.forEach((a, i) => pts.forEach((b, j) => { if (j > i && d(a, b) < min * 1.01) e.push([a, b]); }));
  return e;
}
function curve(f, n, open) {
  const p = Array.from({ length: n + (open ? 1 : 0) }, (_, i) => f(i / n)), e = [];
  for (let i = 0; i < n; i++) e.push([p[i], p[(i + 1) % p.length]]);
  return e;
}
const ring = (r, y, n) => curve(t => v4(Math.cos(t * TAU) * r, y, Math.sin(t * TAU) * r), n);
const signs = n => Array.from({ length: 1 << n }, (_, i) => Array.from({ length: n }, (_, b) => (i >> b & 1) * 2 - 1));

function orb() {
  const e = [];
  for (let i = 0; i < 3; i++) { const a = i / 3 * Math.PI; e.push(...curve(t => v4(Math.cos(t * TAU) * Math.cos(a), Math.sin(t * TAU), Math.cos(t * TAU) * Math.sin(a)), 54)); }
  for (const y of [-.5, .5]) e.push(...ring(Math.sqrt(1 - y * y), y, 46));
  return e;
}
const P = (1 + Math.sqrt(5)) / 2, q = 1 / Math.hypot(1, P);
const icosa = [];
for (const [a, b] of signs(2)) icosa.push(v4(0, a * q, b * P * q), v4(a * q, b * P * q, 0), v4(a * P * q, 0, b * q));

export const SHAPES = {
  orb: spread(orb()),
  tetra: spread(hull([v4(0, 1.05, 0), ...[0, 1, 2].map(i => v4(Math.cos(i / 3 * TAU) * .99, -.35, Math.sin(i / 3 * TAU) * .99))])),
  octa: spread(hull([v4(1, 0, 0), v4(-1, 0, 0), v4(0, 1, 0), v4(0, -1, 0), v4(0, 0, 1), v4(0, 0, -1)])),
  cube: spread(hull(signs(3).map(([x, y, z]) => v4(x * .62, y * .62, z * .62)))),
  icosa: spread(hull(icosa)),
  tesseract: spread(hull(signs(4).map(s => s.map(x => x * .55)))),
  knot: spread(curve(t => { const a = t * TAU, r = .62 + .26 * Math.cos(3 * a); return v4(r * Math.cos(2 * a), r * Math.sin(2 * a), .34 * Math.sin(3 * a)); }, 200)),
  helix: spread([
    ...[0, Math.PI].flatMap(o => curve(t => v4(Math.cos(t * TAU * 1.6 + o) * .45, t * 2.1 - 1.05, Math.sin(t * TAU * 1.6 + o) * .45), 70, true)),
    ...Array.from({ length: 13 }, (_, i) => { const t = (i + .5) / 13, a = t * TAU * 1.6; return [v4(Math.cos(a) * .45, t * 2.1 - 1.05, Math.sin(a) * .45), v4(-Math.cos(a) * .45, t * 2.1 - 1.05, -Math.sin(a) * .45)]; })]),
  saturn: spread([
    ...[0, 1, 2].flatMap(i => { const a = i / 3 * Math.PI; return curve(t => v4(Math.cos(t * TAU) * Math.cos(a) * .55, Math.sin(t * TAU) * .55, Math.cos(t * TAU) * Math.sin(a) * .55), 28); }),
    ...ring(.55, 0, 28), ...[.82, .94, 1.12].flatMap(r => curve(t => { const x = Math.cos(t * TAU) * r; return v4(x, x * .34, Math.sin(t * TAU) * r); }, 44))]),
};
export const BY_FINGERS = ['orb', 'tetra', 'octa', 'cube', 'icosa', 'tesseract'];
