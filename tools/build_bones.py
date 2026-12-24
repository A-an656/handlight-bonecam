"""Sculpts the skeleton meshes used by the X-ray app.

Every bone is an original shape described with signed distance functions,
turned into a mesh with marching cubes and packed into assets/bones.bin.
Units are centimetres. +x right, +y up, +z towards the viewer; eyes sit at y=0.

    pip install numpy scikit-image && python tools/build_bones.py
"""
import json, os, struct
import numpy as np
from skimage.measure import marching_cubes

V = lambda *a: np.array(a, np.float32)

def ell(p, c, r):
    q = (p - V(*c)) / V(*r)
    k = np.linalg.norm(q, axis=-1)
    return (k - 1) * min(r)

def cap(p, a, b, ra, rb=None, flat=None):
    """Capsule from a to b, radius blending ra to rb. flat squashes one axis."""
    rb = ra if rb is None else rb
    a, b = V(*a), V(*b)
    if flat is not None:
        s = 1 / V(*flat); p, a, b = p * s, a * s, b * s
    ab = b - a
    t = np.clip(((p - a) @ ab) / (ab @ ab), 0, 1)
    d = np.linalg.norm(p - a - t[..., None] * ab, axis=-1)
    return d - (ra + (rb - ra) * t)

def su(a, b, k=.6):   # smooth union
    h = np.clip(.5 + .5 * (b - a) / k, 0, 1)
    return b + (a - b) * h - k * h * (1 - h)

def ss(a, b, k=.4):   # smooth subtract b from a
    return -su(-a, b, k)

def mirror(p):
    q = p.copy(); q[..., 0] = np.abs(q[..., 0]); return q

def arch(t, w, d, z0):
    """Dental arch. t runs 0..1 from the midline to the last molar."""
    a = t * 1.45
    return w * np.sin(a), z0 - d * (1 - np.cos(a))

def teeth(p, y, up, w, d, z0):
    """Seven teeth per side; p is already mirrored."""
    out = np.full(p.shape[:-1], 9., np.float32)
    ts = [.085, .245, .39, .53, .67, .83, 1.0]
    wd = [.40, .34, .37, .37, .39, .50, .50]
    ln = [1.0, .9, 1.05, .85, .8, .75, .7]
    for t, r, l in zip(ts, wd, ln):
        x, z = arch(t, w, d, z0)
        crown = cap(p, (x, y, z), (x * .99, y + up * l * .55, z), r * .93, r * .8)
        root = cap(p, (x, y + up * l * .6, z), (x * .95, y + up * 1.9, z - .25), r * .55, .12)
        out = np.minimum(out, su(crown, root, .15))
    return out

def cranium(p0):
    p = mirror(p0)
    d = ell(p, (0, 4.5, -2.2), (6.9, 6.7, 9.1))
    d = su(d, ell(p, (0, 3.9, 2.4), (5.7, 5.0, 5.4)), 1.6)           # forehead
    d = su(d, ell(p, (0, .4, -8.0), (4.4, 3.6, 3.2)), 1.6)           # occiput
    d = ss(d, ell(p, (8.9, 1.2, 3.6), (2.6, 3.2, 3.6)), 1.2)         # temples
    inner = su(ell(p, (0, 4.6, -2.2), (6.35, 6.1, 8.5)), ell(p, (0, 5.2, 2.0), (4.9, 3.9, 4.6)), 1.5)
    d = su(d, cap(p, (.9, 1.55, 7.7), (4.7, 1.45, 5.9), .62, .5), .7)  # brow
    d = su(d, cap(p, (4.75, 1.3, 5.9), (4.9, -1.7, 5.5), .5, .62), .5) # outer orbit
    face = ell(p, (0, -2.9, 4.6), (3.7, 3.7, 3.3))
    d = su(d, face, .9)
    d = su(d, cap(p, (0, 1.2, 7.6), (0, -1.35, 8.75), .5, .42), .5)    # nasal bone
    d = su(d, cap(p, (2.2, -2.2, 6.9), (4.7, -2.1, 5.6), .62, .8), .7) # cheekbone
    d = su(d, ell(p, (0, -5.1, 4.6), (2.9, 1.5, 3.1)), .7)             # maxilla
    d = ss(d, inner, .15)
    d = ss(d, ell(p, (3.2, -.15, 7.6), (2.12, 1.85, 3.5)), .35)         # orbits
    d = ss(d, ell(p, (2.4, -.2, 4.6), (.9, .8, 1.8)), .4)
    nose = su(ell(p, (.55, -3.35, 8.0), (.72, .95, 2.6)), ell(p, (0, -2.2, 8.1), (.55, 1.2, 2.3)), .5)
    d = ss(d, nose, .2)
    d = np.minimum(d, cap(p, (0, -2.4, 6.4), (0, -4.1, 7.1), .1, .14)) # septum
    d = ss(d, ell(p, (0, -5.9, 3.0), (2.0, 1.5, 3.1)), .4)             # palate
    d = ss(d, ell(p, (4.6, -4.6, 5.3), (1.5, 1.6, 1.8)), .6)           # below cheek
    zy = su(cap(p, (4.8, -2.1, 5.4), (6.7, -1.7, 2.7), .62, .38, (1, 1.25, 1)),
            cap(p, (6.7, -1.7, 2.7), (6.75, -1.4, -.8), .36, .5, (1, 1.25, 1)), .3)
    d = su(d, zy, .35)
    d = su(d, cap(p, (5.9, -.9, -2.6), (5.5, -4.1, -2.0), 1.05, .5), .7)  # mastoid
    d = su(d, cap(p, (2.6, -2.2, 1.6), (2.8, -4.7, 1.9), .5, .3), .5)     # pterygoid
    d = ss(d, ell(p, (7.1, -.9, -1.2), (1.2, .42, .42)), .15)             # ear canal
    d = ss(d, ell(p, (0, -3.2, -4.2), (1.6, 2.4, 1.8)), .3)               # foramen magnum
    # sutures: shallow grooves that catch the light
    s = np.abs(p[..., 2] - 1.6 + .25 * np.sin(p[..., 0] * 5) + .12 * np.sin(p[..., 0] * 13))
    d = d + .10 * np.exp(-(s / .13) ** 2) * (p[..., 1] > 4.2)
    return d

def mandible(p0):
    p = mirror(p0)
    d = cap(p, (0, -10.5, 6.9), (1.7, -10.6, 6.5), .82, .8)
    d = su(d, ell(p, (0, -10.9, 7.1), (1.2, .7, .7)), .5)
    d = su(d, cap(p, (1.6, -10.4, 6.5), (5.0, -8.3, 1.0), .78, .72, (.8, 1.35, 1)), .6)
    d = su(d, cap(p, (5.0, -8.0, .9), (5.9, -2.6, -.5), 1.0, .5, (.45, 1, 1.35)), .6)
    d = su(d, cap(p, (5.6, -2.5, -.5), (6.2, -1.95, -.6), .48), .3)
    d = su(d, cap(p, (5.4, -4.8, 1.3), (5.5, -2.5, 2.3), .5, .2, (.6, 1, 1)), .5)
    for i in range(8):
        x, z = arch(i / 7, 2.75, 3.7, 7.25)
        d = su(d, ell(p, (x, -9.5, z), (.55, .75, .6)), .4)
    d = ss(d, ell(p, (1.9, -10.0, 7.6), (.2, .2, .7)), .1)
    return d

def upper_teeth(p): return teeth(mirror(p), -7.3, 1, 2.85, 3.9, 7.7)
def lower_teeth(p): return teeth(mirror(p), -7.75, -1, 2.75, 3.7, 7.35)

def spine(p0):
    p = mirror(p0); d = np.full(p.shape[:-1], 9., np.float32)
    for i in range(6):
        y, z, s = -5.6 - i * 2.05, -3.6 + .5 * np.sin(i * .7), 1 + i * .06
        b = ell(p, (0, y, z), (1.5 * s, 1.0, 1.15 * s))
        b = np.maximum(b, np.abs(p[..., 1] - y) - .74)
        b = su(b, cap(p, (1.2 * s, y, z - .4), (2.2 * s, y - .15, z - .7), .5, .35), .3)
        b = su(b, cap(p, (1.7, y - .1, z - 1.2), (0, y - .7, z - 3.0), .42, .32), .4)
        b = ss(b, cap(p, (0, y - 2, z - 1.75), (0, y + 2, z - 1.75), .62), .15)
        d = np.minimum(d, b)
    return d

# finger bones: length 1 along +y, thickness is scaled at runtime
def longbone(base, waist, head, bend=.02, notch=True):
    def f(p):
        y = np.clip(p[..., 1], 0, 1)
        r = waist + (base - waist) * np.exp(-(y / .17) ** 2) + (head - waist) * np.exp(-((1 - y) / .13) ** 2)
        q = p.copy(); q[..., 2] = q[..., 2] * 1.18 + bend * 4 * y * (1 - y)
        e = np.maximum(np.maximum(-p[..., 1] + .02, p[..., 1] - .98), 0)
        d = np.sqrt(q[..., 0] ** 2 + q[..., 2] ** 2 + (e * 1.6) ** 2) - r
        if notch:
            m = mirror(p)
            d = su(d, ell(m, (head * .55, .93, .02), (head * .62, .075, head * .8)), .03)
            d = ss(d, cap(p, (0, 1.03, -.3), (0, 1.03, .3), .035), .03)
        return d * .7
    return f

def tip(p):
    m = mirror(p)
    d = longbone(.125, .055, .06, notch=False)(p) / .7
    d = su(d, ell(m, (.045, .9, 0), (.075, .1, .05)), .04)
    return d * .7

def carpal(p):
    n = .05 * np.sin(p[..., 0] * 5 + 1) * np.sin(p[..., 1] * 4.3) + .04 * np.sin(p[..., 2] * 6 + p[..., 0] * 3)
    return ell(p, (0, 0, 0), (.5, .46, .42)) + n

def mesh(name, f, lo, hi, h):
    ax = [np.arange(l, u + h, h, dtype=np.float32) for l, u in zip(lo, hi)]
    g = np.stack(np.meshgrid(*ax, indexing='ij'), -1)
    v, t, _, _ = marching_cubes(f(g).astype(np.float32), 0, spacing=(h, h, h), allow_degenerate=False)
    v = (v + V(*lo)).astype(np.float32)
    e = h * .5
    n = np.stack([f(v + V(*(e * (i == k) for i in range(3)))) - f(v - V(*(e * (i == k) for i in range(3)))) for k in range(3)], -1)
    n /= np.linalg.norm(n, axis=-1, keepdims=True) + 1e-9
    a, b, c = v[t[0]]
    if np.dot(np.cross(b - a, c - a), n[t[0]].sum(0)) < 0: t = t[:, ::-1]
    print(f'{name:10} {len(v):6} verts {len(t):6} tris')
    return name, v, n, t

def pack(filename, parts):
    """Writes meshes as one file: header, 16-bit positions, 8-bit normals (plus a flow value), indices."""
    head, blob = [], b''
    def put(a):
        nonlocal blob
        o = len(blob); blob += a.tobytes(); blob += b'\0' * (-len(blob) % 4); return o
    for name, v, n, t, *flow in parts:
        s = float(np.abs(v).max()); f = flow[0] if flow else np.zeros(len(v))
        q = np.concatenate([np.round(n * 127), np.round(np.clip(f, 0, 1) * 127)[:, None]], 1)
        head.append(dict(name=name, scale=s, verts=len(v), index=int(t.size),
                         pos=put(np.round(v / s * 32767).astype('<i2')), nrm=put(q.astype('i1')),
                         idx=put(t.astype('<u4' if len(v) > 65535 else '<u2')), wide=len(v) > 65535))
    j = json.dumps(head).encode(); j += b' ' * (-len(j) % 4)
    out = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'assets', filename)
    open(out, 'wb').write(struct.pack('<I', len(j)) + j + blob)
    print(filename, os.path.getsize(out) // 1024, 'KB')

if __name__ == '__main__':
    parts = [
        mesh('cranium', cranium, (-8.5, -9, -12.5), (8.5, 12.5, 10.5), .25),
        mesh('mandible', mandible, (-7.5, -12.5, -3), (7.5, -.5, 9), .2),
        mesh('teethU', upper_teeth, (-4, -8.4, 1.5), (4, -4.6, 9), .11),
        mesh('teethL', lower_teeth, (-4, -10.6, 1.5), (4, -6.8, 9), .11),
        mesh('spine', spine, (-4.5, -18, -8.5), (4.5, -4, -1), .27),
        mesh('metacarpal', longbone(.125, .062, .118), (-.3, -.2, -.3), (.3, 1.2, .3), .022),
        mesh('phalanx', longbone(.155, .085, .118), (-.3, -.25, -.3), (.3, 1.25, .3), .024),
        mesh('tip', tip, (-.3, -.25, -.3), (.3, 1.2, .3), .022),
        mesh('carpal', carpal, (-.7, -.7, -.7), (.7, .7, .7), .075),
        mesh('forearm', longbone(.075, .034, .04, .01, False), (-.2, -.2, -.2), (.2, 1.2, .2), .018),
    ]
    pack('bones.bin', parts)
