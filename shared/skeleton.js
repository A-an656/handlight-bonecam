// Poses the skeleton from tracked points. put(mesh, X, Y, Z, origin, gain, grain, core, depth) does the drawing.
import { clamp, norm, cross, mix, sub, add, mul, dot, len } from './tracker.js?v=6';

const flip = (p, H) => [p[0], H - p[1], p[2]];
/** Where the head is: axes in pixels per centimetre with y up, and the point between the ears. */
export function headFrame(f, H) {
  const { right: R, up: U, fwd: Z, cm } = f, X = mul(R, cm), Y = mul(U, cm), F = mul(Z, cm);
  const world = (x, y, z) => add(add(mul(X, x), mul(Y, y)), mul(F, z));
  return { X, Y, F, R, U, Z, cm, world, o: sub(flip(f.eyes, H), world(0, 0, 5.2)) };
}
export function skull(f, H, put) {
  const { X, Y, F, R, U, cm, world, o } = headFrame(f, H);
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
export function handBones(h, H, put) {
  const p = h.pts.map(q => flip(q, H)), P = h.palm, side = [h.side[0], -h.side[1], h.side[2]], up = [h.up[0], -h.up[1], h.up[2]], nrm = norm(cross(side, up));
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
