// Stand-in performer: synthetic hands and head, so the effects run with no camera.
import { readHand, readFace, mix } from './tracker.js?v=5';

const FINGERS = [ // knuckle x, y, then three bone lengths and the spread angle
  [.30, .95, .45, .28, .22, .13], [.05, 1, .5, .32, .23, .02], [-.18, .93, .46, .3, .22, -.09], [-.4, .8, .36, .22, .2, -.22]];

/** pose: { id, x, y, size, open:[thumb,index,middle,ring,pinky] 0..1, pinch 0..1, roll, yaw, left } */
export function makeHand(pose) {
  const { x, y, size, open = [1, 1, 1, 1, 1], pinch = 0, roll = 0, yaw = 0, left = false } = pose;
  const pts = [[0, 0, 0]];
  const t = open[0];
  pts.push([.3, .2, .05], [.52 - .1 * (1 - t), .46, .12 + .1 * (1 - t)]);
  pts.push(mix([.3, .62, .4], [.76, .7, .1], t), mix([.02, .66, .46], [.95, .92, .06], t));
  FINGERS.forEach(([kx, ky, a, b, c, sp], i) => {
    let p = [kx, ky, 0], ang = 0; pts.push(p);
    const curl = 1 - open[i + 1];
    [[a, 1.45], [b, 1.75], [c, 1.1]].forEach(([l, m]) => {
      ang += curl * m + .06;
      p = [p[0] + Math.sin(sp) * l * Math.cos(ang), p[1] + Math.cos(sp) * l * Math.cos(ang), p[2] + Math.sin(ang) * l];
      pts.push(p);
    });
  });
  if (pinch > 0) {
    const meet = [.52, 1.12, .42];
    const goal = { 3: [.62, .82, .3], 4: meet, 6: [.36, 1.3, .22], 7: [.46, 1.3, .42], 8: [.53, 1.14, .44] };
    for (const k in goal) pts[k] = mix(pts[k], goal[k], pinch);
  }
  const s = left ? -1 : 1, cr = Math.cos(roll), sr = Math.sin(roll), cy = Math.cos(yaw), sy = Math.sin(yaw);
  const out = pts.map(([a, b, c]) => {
    a *= s; b -= .6;
    const a2 = a * cy + c * sy, c2 = c * cy - a * sy;
    return [x + (a2 * cr - b * sr) * size, y - (a2 * sr + b * cr) * size, c2 * size];
  });
  return readHand(pose.id, out, false);
}

const FACE_CM = { eyeR: [4.45, 0, 0], eyeL: [-4.45, 0, 0], brow: [0, 1.6, 3], chin: [0, -11.6, 1.6], lipU: [0, -7.1, 3.2], lipD: [0, -7.35, 3.2],
  cheekR: [7.65, -1.6, -5], cheekL: [-7.65, -1.6, -5], mouthR: [2.6, -7.2, 2], mouthL: [-2.6, -7.2, 2], nose: [0, -3.9, 5] };

/** pose: { x, y, cm (px per cm), yaw, pitch, roll, jaw (cm) } */
export function makeFace({ x, y, cm, yaw = 0, pitch = 0, roll = 0, jaw = 0 }) {
  const p = {};
  for (const k in FACE_CM) {
    let [a, b, c] = FACE_CM[k];
    if (k === 'lipD' || k === 'chin') b -= jaw + (k === 'lipD' ? .45 : 0);
    [a, c] = [a * Math.cos(yaw) + c * Math.sin(yaw), c * Math.cos(yaw) - a * Math.sin(yaw)];
    [b, c] = [b * Math.cos(pitch) + c * Math.sin(pitch), c * Math.cos(pitch) - b * Math.sin(pitch)];
    [a, b] = [a * Math.cos(roll) - b * Math.sin(roll), a * Math.sin(roll) + b * Math.cos(roll)];
    p[k] = [x + a * cm, y - b * cm, c * cm];
  }
  return readFace(p, true);
}

const BONES = [[0, 1, 2, 3, 4], [5, 6, 7, 8], [9, 10, 11, 12], [13, 14, 15, 16], [17, 18, 19, 20]];

/** Paints a dim room with a softly lit figure in place of the camera picture. */
export function paintDemo(cv, W, H, { hands, face }) {
  const k = cv.width / W, g = cv.getContext('2d');
  g.setTransform(1, 0, 0, 1, 0, 0);
  const bg = g.createRadialGradient(cv.width * .3, cv.height * .2, 0, cv.width * .5, cv.height * .5, cv.width * .8);
  bg.addColorStop(0, '#6d675f'); bg.addColorStop(.5, '#3a3836'); bg.addColorStop(1, '#171719');
  g.fillStyle = bg; g.fillRect(0, 0, cv.width, cv.height);
  g.setTransform(k, 0, 0, k, 0, 0);
  g.fillStyle = 'rgba(12,14,20,.55)'; g.fillRect(W * .68, H * .06, W * .2, H * .5);
  g.strokeStyle = 'rgba(190,180,165,.25)'; g.lineWidth = Math.max(4, W * .006); g.strokeRect(W * .68, H * .06, W * .2, H * .5);
  g.lineCap = g.lineJoin = 'round';
  if (face) {
    const c = face.cm, at = (a, b, d) => [face.eyes[0] + (face.right[0] * a + face.up[0] * b + face.fwd[0] * d) * c, face.eyes[1] - (face.right[1] * a + face.up[1] * b + face.fwd[1] * d) * c];
    const [sx, sy] = [face.eyes[0] - face.fwd[0] * 6 * c, face.eyes[1] + 19 * c];
    g.fillStyle = '#8a6552'; g.beginPath(); g.ellipse(sx, sy - 5 * c, 5.6 * c, 8 * c, 0, 0, 7); g.fill();
    g.fillStyle = '#1d1f24'; g.beginPath(); g.moveTo(sx - 25 * c, H + 20); g.bezierCurveTo(sx - 24 * c, sy, sx - 9 * c, sy + c, sx - 5 * c, sy - 2 * c);
    g.quadraticCurveTo(sx, sy + 3 * c, sx + 5 * c, sy - 2 * c); g.bezierCurveTo(sx + 9 * c, sy + c, sx + 24 * c, sy, sx + 25 * c, H + 20); g.fill();
    const roll = -face.roll, el = (p, rx, ry, col) => { g.fillStyle = col; g.beginPath(); g.ellipse(p[0], p[1], rx * c, ry * c, roll, 0, 7); g.fill(); };
    el(at(0, 4.6, -7.5), 9.4, 9.2, '#19140f');
    const skin = g.createLinearGradient(face.eyes[0] - 8 * c, 0, face.eyes[0] + 8 * c, 0); skin.addColorStop(0, '#c0937a'); skin.addColorStop(1, '#77543f');
    el(at(0, -1.8 - face.jaw * .4, -3), 7.7, 10.6 + face.jaw * .5, skin);
    el(at(0, 7.6, -3.4), 8, 3.7, '#19140f');
    for (const s of [-1, 1]) { el(at(3.2 * s, .1, .6), 1.45, .55, '#e4dcd2'); el(at(3.2 * s, .1, .8), .6, .58, '#241a14'); el(at(3.3 * s, 1.9, .8), 1.9, .3, '#2a1f18'); }
    el(at(0, -3.7, 2.6), 1.25, .8, '#9a6e58');
    el(at(0, -7.2 - face.jaw / 2, 1.6), 2.4, .3 + face.jaw / 2, '#5d3029');
  }
  for (const h of hands) {
    const p = h.pts, s = h.palm;
    const lit = g.createLinearGradient(h.center[0] - s, h.center[1] - s, h.center[0] + s, h.center[1] + s);
    lit.addColorStop(0, '#c99c82'); lit.addColorStop(1, '#8a6250');
    g.strokeStyle = g.fillStyle = lit;
    const d = [p[0][0] - p[9][0], p[0][1] - p[9][1]];
    g.lineWidth = s * .62; g.beginPath(); g.moveTo(p[0][0] - d[0] * .1, p[0][1] - d[1] * .1); g.lineTo(p[0][0] + d[0] * 1.1, p[0][1] + d[1] * 1.1); g.stroke();
    g.strokeStyle = '#1d1f24'; g.lineWidth = s * .95; g.beginPath(); g.moveTo(p[0][0] + d[0] * 1.2, p[0][1] + d[1] * 1.2); g.lineTo(p[0][0] + d[0] * 6, p[0][1] + d[1] * 6 + s); g.stroke();
    g.strokeStyle = lit; g.lineWidth = s * .3; g.beginPath(); [0, 1, 2, 5, 9, 13, 17, 0].forEach((i, n) => g[n ? 'lineTo' : 'moveTo'](p[i][0], p[i][1])); g.closePath(); g.fill(); g.stroke();
    BONES.forEach((f, i) => { g.lineWidth = s * (i === 0 ? .27 : i === 4 ? .2 : .235); g.beginPath(); f.forEach((j, n) => g[n ? 'lineTo' : 'moveTo'](p[j][0], p[j][1])); g.stroke(); });
  }
}
