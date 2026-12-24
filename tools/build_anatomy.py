"""Sculpts the soft anatomy used by Mindcam: brain, blood vessels, eyes and the head outline.

Uses the same units and helpers as build_bones.py and writes assets/anatomy.bin.

    python tools/build_anatomy.py
"""
import os
import numpy as np
from build_bones import V, ell, cap, su, ss, mirror, mesh, pack

rng = np.random.default_rng(11)

def warp(p):
    x, y, z = p[..., 0], p[..., 1], p[..., 2]
    return (x + .55 * np.sin(y * .9 + 1.3) + .4 * np.sin(z * .7), y + .55 * np.sin(z * .8 + .4) + .35 * np.sin(x * 1.1 + 2), z + .5 * np.sin(x * .9) + .4 * np.sin(y * .8 + 1))

def brain_smooth(p0):
    p = mirror(p0)
    d = ell(p, (2.35, 5.3, -2.0), (3.35, 4.75, 7.5))
    d = su(d, ell(p, (2.4, 4.6, 2.6), (2.7, 3.5, 2.9)), .8)          # frontal lobe
    d = su(d, ell(p, (4.0, 2.4, -.8), (1.75, 1.9, 4.0)), .6)         # temporal lobe
    return d

def brain(p0):
    d = brain_smooth(p0)
    # winding folds: the zero lines of a warped gyroid
    x, y, z = warp(p0); f = 1.75
    g = np.sin(f * x) * np.cos(f * y) + np.sin(f * y) * np.cos(f * z) + np.sin(f * z) * np.cos(f * x)
    d = d + .42 * np.exp(-(g / .34) ** 2) - .06
    d = np.maximum(d, .09 - np.abs(p0[..., 0]) + .05 * np.sin(p0[..., 2] * 2) * np.sin(p0[..., 1] * 2))  # the gap between the halves
    m = mirror(p0)
    c = ell(m, (1.9, .1, -6.6), (2.6, 1.75, 2.3)) + .10 * np.sin(p0[..., 1] * 11 + 1.2 * np.cos(p0[..., 0] * .7))
    stem = su(cap(p0, (0, 1.6, -3.4), (0, -1.2, -4.0), .95, .8), cap(p0, (0, -1.2, -4.0), (0, -5.2, -4.4), .75, .5), .4)
    return np.minimum(d, np.minimum(c, stem))

def head(p0):
    p = mirror(p0)
    d = ell(p, (0, 4.5, -2.0), (7.75, 7.8, 9.9))
    d = su(d, ell(p, (0, -2.6, 1.6), (6.5, 8.0, 6.6)), 2.2)
    d = su(d, ell(p, (0, -9.7, 5.2), (2.9, 2.0, 2.7)), 2.0)
    d = su(d, cap(p, (0, .2, 7.5), (0, -3.5, 9.4), .5, .95), 1.0)
    d = su(d, cap(p, (.6, -3.9, 8.6), (1.25, -4.0, 8.0), .6, .5), .5)
    d = su(d, ell(p, (0, -7.2, 7.5), (2.3, 1.05, 1.0)), .8)
    d = ss(d, ell(p, (3.2, -.1, 8.4), (1.9, 1.1, 1.3)), 1.1)
    d = su(d, ell(p, (7.7, -1.1, -1.4), (.65, 2.9, 1.7)), .5)
    return su(d, cap(p, (0, -7, -2.6), (0, -19, -3.6), 5.0, 5.2), 2.0)

eye = lambda p: ell(p, (0, 0, 0), (1, 1, 1))

# ---------- vessels ----------
paths = {'artery': [], 'vein': [], 'nerve': []}

def grad(f, q, e=.05):
    q = np.asarray(q, np.float32); P = np.stack([q + V(*(s * e * (i == k) for i in range(3))) for k in range(3) for s in (1, -1)])
    d = f(P); return V(d[0] - d[1], d[2] - d[3], d[4] - d[5]) / (2 * e)

def cling(f, q, depth):
    for _ in range(3):
        n = grad(f, q); L = np.linalg.norm(n) + 1e-6
        q = q - n / L * (float(f(q[None])[0]) + depth) / max(L, .4)
    return q, n / L

def grow(kind, f, depth, start, aim, r, length, t0=0., split=.13, wander=.5, gen=0):
    """Walks over a surface, wandering and branching the way small vessels do."""
    q = np.asarray(start, np.float32); d = np.asarray(aim, np.float32); d /= np.linalg.norm(d)
    pts, rad, ts, step = [], [], [], .42
    turn = rng.normal() * wander
    n_steps = int(length / step)
    for i in range(n_steps):
        q, n = cling(f, q, depth)
        pts.append(q.copy()); rad.append(r * (1 - .72 * i / n_steps)); ts.append(t0 + i * step)
        turn = turn * .72 + rng.normal() * wander * .55
        d = d - n * (d @ n); d /= np.linalg.norm(d) + 1e-6
        s = np.cross(n, d); d = d * np.cos(turn * .5) + s * np.sin(turn * .5)
        if gen < 4 and i > 1 and rng.random() < split and rad[-1] > .035:
            side = rng.choice([-1, 1]); a = rng.uniform(.5, .95)
            grow(kind, f, depth, q, d * np.cos(a) + s * side * np.sin(a), rad[-1] * .74, (length - i * step) * rng.uniform(.5, .85), ts[-1], split, wander, gen + 1)
        q = q + d * step
    if len(pts) > 3: paths[kind].append((np.array(pts), np.array(rad), np.array(ts)))

def line(kind, pts, r0, r1, t0=0.):
    """A smooth vessel through fixed points."""
    P = np.array(pts, np.float32); P = np.vstack([2 * P[0] - P[1], P, 2 * P[-1] - P[-2]]); out = []
    for i in range(1, len(P) - 2):
        for t in np.linspace(0, 1, 9)[:-1]:
            a, b, c, d = P[i - 1:i + 3]
            out.append(.5 * (2 * b + (c - a) * t + (2 * a - 5 * b + 4 * c - d) * t * t + (3 * b - a - 3 * c + d) * t ** 3))
    out.append(P[-2]); out = np.array(out)
    ts = t0 + np.r_[0, np.cumsum(np.linalg.norm(np.diff(out, axis=0), axis=1))]
    paths[kind].append((out, np.linspace(r0, r1, len(out)), ts)); return out[-1], ts[-1]

def vessels():
    for s in (-1, 1):
        m = lambda *q: (q[0] * s, *q[1:])
        e, t = line('artery', [m(2.9, -18.5, -1.8), m(3.2, -13, -1.6), m(4.0, -9, -1.2)], .34, .27)
        line('artery', [m(4.0, -9, -1.2), m(3.4, -5, -2), m(2.4, -1.5, -1.2), m(1.5, 1.6, .4)], .26, .17, t)
        line('vein', [m(4.0, -18.5, -.6), m(4.6, -13, -.8), m(5.3, -8.6, -1.6), m(5.6, -4.6, -2.6)], .38, .28)
        e, t2 = line('artery', [m(4.0, -9, -1.2), m(5.6, -6.2, -.2), m(6.6, -2.6, .4), m(7.0, .6, .8)], .22, .15, t)
        for a, L in ((( .1, 1, .75), 13), ((0, 1, -.25), 13), ((-.05, .7, -1), 11)): grow('artery', head, .45, m(7.0, .6, .8), m(*a), .125, L, t2)
        grow('artery', head, .5, m(5.2, -8.6, 2.2), m(-.35, .25, 1), .14, 12, t + 4, .15)     # across the cheek
        grow('artery', head, .5, m(3.4, -9.6, 5.6), m(-.4, 1, .3), .10, 8, t + 9, .16)
        grow('artery', head, .5, m(4.4, -5.4, 5.4), m(-.6, .7, .5), .10, 10, t + 8, .2)
        grow('artery', head, .5, m(5.6, -3.2, 4.0), m(-.7, .3, .6), .09, 9, t + 8, .2)
        grow('vein', head, .4, m(3.0, -8.8, 6.0), m(.4, 1, .2), .10, 11, 9, .18)
        grow('vein', head, .4, m(6.2, -5.2, 1.0), m(-.2, .8, .9), .15, 13, 6, .16)
        grow('vein', head, .4, m(1.2, 1.5, 8.6), m(.25, 1, .1), .12, 14, 22, .15)             # forehead
        grow('vein', head, .4, m(6.9, -1.5, -3), m(0, 1, -.5), .14, 14, 12, .14)
        for a, L in (((.6, .5, .9), 9), ((.9, .8, .1), 11), ((.9, .3, -.7), 12), ((.5, 1, -.2), 11)): grow('artery', brain_smooth, .02, m(4.3, 2.6, 1.2), m(*a), .12, L, t + 13, .17)
        for z in (3.2, .6, -2.2, -5): grow('vein', brain_smooth, .0, m(.7, 9.4, z), m(1, -.2, rng.normal() * .3), .10, 8, 30, .16)
        line('nerve', [m(3.0, -.1, 4.2), m(2.0, 0, 2.0), m(.5, .3, .1), m(-.8, .5, -1.2)], .19, .15)
    line('vein', [(0, 6.8, 5.6), (0, 9.7, 2), (0, 10.4, -2), (0, 8.4, -7), (0, 3.2, -9.6)], .15, .24, 26)

def tubes(name, sides=5):
    vs, ns, ts, fs, o = [], [], [], [], 0
    for P, R, T in paths[name]:
        d = np.gradient(P, axis=0); d /= np.linalg.norm(d, axis=1, keepdims=True) + 1e-9
        u = np.cross(d, V(.31, .2, .93)); u /= np.linalg.norm(u, axis=1, keepdims=True) + 1e-9; w = np.cross(d, u)
        a = np.arange(sides) / sides * 2 * np.pi
        n = u[:, None] * np.cos(a)[None, :, None] + w[:, None] * np.sin(a)[None, :, None]
        vs.append((P[:, None] + n * R[:, None, None]).reshape(-1, 3)); ns.append(n.reshape(-1, 3)); ts.append(np.repeat(T, sides))
        i, j = np.meshgrid(np.arange(len(P) - 1), np.arange(sides), indexing='ij'); k = (j + 1) % sides
        q = lambda i, j: (o + i * sides + j).ravel()
        fs += [np.stack([q(i, j), q(i, k), q(i + 1, j)], 1), np.stack([q(i, k), q(i + 1, k), q(i + 1, j)], 1)]; o += len(P) * sides
    v, n, t = np.concatenate(vs).astype(np.float32), np.concatenate(ns), np.concatenate(fs)
    a, b, c = v[t[0]]
    if np.dot(np.cross(b - a, c - a), n[t[0]].sum(0)) < 0: t = t[:, ::-1]
    print(f'{name:10} {len(v):6} verts {len(t):6} tris, {len(paths[name])} branches')
    return name, v, n, t, np.concatenate(ts) / 60      # how far from the heart, for the pulse

if __name__ == '__main__':
    vessels()
    pack('anatomy.bin', [
        mesh('brain', brain, (-6.4, -5.8, -10.2), (6.4, 10.6, 6.2), .19),
        mesh('head', head, (-9, -17.5, -12.5), (9, 12.8, 11), .55),
        mesh('eye', eye, (-1.1, -1.1, -1.1), (1.1, 1.1, 1.1), .12),
        tubes('artery'), tubes('vein'), tubes('nerve', 7)])
