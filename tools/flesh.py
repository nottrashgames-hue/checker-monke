# Paints the inside of the ragdolls: a cross-section of a limb (skin, fat, bundles of muscle, vessels, clots) and torn
# muscle fibre, each with a surface map (normal x, normal y, gloss). usage: python3 tools/flesh.py
import numpy as np; from PIL import Image
rng = np.random.default_rng(7)
def noise(n, fx, fy, octaves=5, seed=0, gain=.5):
    r = np.random.default_rng(seed); out = np.zeros((n, n), np.float32); a = 1.; tot = 0
    for o in range(octaves):
        gx, gy = min(n, int(fx * 2**o)), min(n, int(fy * 2**o)); g = r.random((gy, gx), dtype=np.float32)
        y = np.arange(n) / n * gy; x = np.arange(n) / n * gx; yi = y.astype(int); xi = x.astype(int); ty = (y - yi)[:, None]; tx = (x - xi)[None]; ty = ty * ty * (3 - 2 * ty); tx = tx * tx * (3 - 2 * tx)
        A = g[yi % gy][:, xi % gx]; B_ = g[yi % gy][:, (xi + 1) % gx]; C = g[(yi + 1) % gy][:, xi % gx]; D = g[(yi + 1) % gy][:, (xi + 1) % gx]
        out += a * ((A * (1 - tx) + B_ * tx) * (1 - ty) + (C * (1 - tx) + D * tx) * ty); tot += a; a *= gain
    return out / tot
def cells(X, Y, pts):  # nearest two seeds: distance, distance to the border, id
    n = X.shape[0]; d1 = np.full(X.shape, 9., np.float32); d2 = d1.copy(); ident = np.zeros(X.shape, np.int32)
    for i, (px, py) in enumerate(pts):
        d = np.hypot(X - px, Y - py).astype(np.float32); near = d < d1; d2 = np.where(near, d1, np.minimum(d2, d)); ident = np.where(near, i, ident); d1 = np.where(near, d, d1)
    return d1, d2 - d1, ident
def ss(a, b, x): t = np.clip((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t)
def mix(a, b, t): return a + (np.asarray(b, np.float32) - a) * t[..., None]
def surface(h, gloss, scale):
    gy = (np.roll(h, -1, 0) - np.roll(h, 1, 0)) * scale; gx = (np.roll(h, -1, 1) - np.roll(h, 1, 1)) * scale; l = np.sqrt(gx * gx + gy * gy + 1); return np.stack([-gx / l * .5 + .5, -gy / l * .5 + .5, np.clip(gloss, 0, 1)], -1)
def save(name, a, q): Image.fromarray((np.clip(a, 0, 1) * 255 + .5).astype(np.uint8)).save(f'assets/{name}.webp', quality=q, method=6)
def wound(n=1024):
    y, x = np.mgrid[0:n, 0:n].astype(np.float32); x = x / n * 2 - 1; y = y / n * 2 - 1; wx, wy = noise(n, 5, 5, 5, 1) - .5, noise(n, 5, 5, 5, 2) - .5; X, Y = x + wx * .22, y + wy * .22; r = np.hypot(x + wx * .05, y + wy * .05); fine = noise(n, 60, 60, 4, 3); mid = noise(n, 9, 9, 5, 4)
    a = rng.random(9) * .5 + np.arange(9) / 9 * 6.283; pts = np.concatenate([np.stack([np.cos(a), np.sin(a)], -1) * (.60 + rng.random((9, 1)) * .14), np.stack([np.cos(a[:5] * 1.8), np.sin(a[:5] * 1.8)], -1) * .27])
    d, edge, ident = cells(X, Y, pts); tone = rng.random(len(pts))[ident]
    k = 620; q = rng.random((k, 2)) * 2 - 1; fd, fe, fi = cells(X + (fine - .5) * .03, Y, q); ft = rng.random(k)[fi]  # bundles of fibre, seen end on
    k = 1500; q2 = rng.random((k, 2)) * 2 - 1; sd, se, si = cells(X, Y + (fine - .5) * .02, q2)
    c = np.zeros((n, n, 3), np.float32) + np.array([.40, .030, .030]); c = mix(c, [.27, .012, .016], tone * .8); c = mix(c, [.60, .085, .065], ft * .55); c *= (.62 + .55 * ss(0, .035, fe))[..., None]; c *= (.80 + .28 * ss(0, .02, se))[..., None]; c = mix(c, [.70, .36, .28], (1 - ss(.003, .012, fe)) * (mid > .52) * .55)
    fascia = 1 - ss(.012, .040, edge); c = mix(c, [.74, .50, .40], fascia * (.55 + .4 * fine)); marb = ss(.60, .70, noise(n, 14, 14, 4, 6)) * (1 - ss(.10, .16, edge)); c = mix(c, [.80, .56, .30], marb * .55)
    h = .45 + .22 * ss(0, .05, fe) + .08 * ss(0, .03, se) + .18 * ss(0, .10, edge) + .15 * mid + .06 * fine; gloss = .72 + .2 * mid
    # fat: packed yellow globules under the skin
    band = ss(.80, .845, r + (mid - .5) * .10); k = 1500; aa = rng.random(k) * 6.283; rr = .78 + rng.random(k) * .24; gd, ge, gi = cells(x + wx * .05, y + wy * .05, np.stack([np.cos(aa) * rr, np.sin(aa) * rr], -1)); glob = np.sqrt(ss(0, .030, ge)); fat = mix(np.zeros((n, n, 3), np.float32) + np.array([.80, .50, .17]), [.90, .68, .36], rng.random(k)[gi]) * (.45 + .6 * glob)[..., None]
    c = c * (1 - band[..., None]) + fat * band[..., None]; h = h * (1 - band) + (.42 + .40 * glob) * band; gloss = gloss * (1 - band) + .9 * band
    skin = ss(.945, .960, r); c = mix(c, [.78, .42, .36], skin); h = h * (1 - skin) + (.70 + .1 * fine) * skin
    for (vx, vy, R, wall, col) in [(.40, .30, .052, .020, [.80, .42, .36]), (.49, .19, .044, .009, [.34, .12, .20]), (-.45, -.33, .040, .016, [.78, .40, .34]), (-.36, -.44, .046, .008, [.30, .10, .18]), (.10, -.62, .026, .010, [.80, .46, .40]), (-.30, .52, .024, .018, [.86, .76, .58]), (-.24, .47, .018, .015, [.88, .80, .60])]:  # arteries, veins, nerves
        D = np.hypot(X - vx, (Y - vy) * 1.15) ; ring = 1 - ss(R - .004, R + .004, D); hole = 1 - ss(R - wall - .006, R - wall, D); c = mix(c, col, ring); c = mix(c, [.05, .002, .004], hole); h = h * (1 - ring) + (.95 - .9 * hole) * ring
    # blood runs over all of it, and lies in dark clots
    b = noise(n, 6, 6, 6, 8, .58); wash = ss(.40, .62, b); c = c * (1 - (wash * .62)[..., None]) + c * np.array([.62, .10, .10]) * (wash * .62)[..., None] ; c = mix(c, [.30, .008, .010], wash * .30)
    clot = ss(.585, .640, noise(n, 7, 7, 6, 9, .55)); c = mix(c, [.105, .004, .008], clot * .92); h = h * (1 - clot * .75) + (.62 + .16 * mid) * clot * .75; gloss = np.maximum(gloss, clot * 1.); gloss *= .75 + .4 * fine
    save('wound', np.clip(c, 0, 1) ** (1 / 2.2), 88); save('wound_n', surface(h, gloss, n / 1024 * 9), 90)
def fibre(n=512):
    long_ = noise(n, 26, 2, 5, 21); hair = noise(n, 90, 3, 3, 22); mid = noise(n, 5, 4, 5, 23); warp = noise(n, 4, 4, 4, 24); ix = (np.arange(n)[None] + (warp - .5) * 60).astype(int) % n; iy = np.arange(n)[:, None]; long_ = long_[iy, ix]; hair = hair[iy, ix]
    c = np.zeros((n, n, 3), np.float32) + np.array([.42, .028, .028]); c = mix(c, [.20, .006, .010], 1 - ss(.35, .55, long_)); c = mix(c, [.66, .12, .09], ss(.52, .72, hair) * .6); c = mix(c, [.80, .52, .42], ss(.60, .68, long_) * ss(.45, .6, mid) * .75); c = mix(c, [.09, .003, .006], ss(.58, .70, noise(n, 5, 5, 5, 25)) * .85)
    h = long_ * .8 + hair * .3; tear = noise(n, 11, 2, 4, 26)[iy, ix]; tear = (np.argsort(np.argsort(tear, axis=None)).reshape(n, n) / (n * n)).astype(np.float32)
    save('fibre', c ** (1 / 2.2), 88); s = surface(h, .75 + .25 * mid, 5); s[..., 2] = tear; save('fibre_n', s, 92)
wound(); fibre()
