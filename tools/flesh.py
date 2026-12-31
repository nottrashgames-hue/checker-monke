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
def fibre(n=512):
    long_ = noise(n, 26, 2, 5, 21); hair = noise(n, 90, 3, 3, 22); mid = noise(n, 5, 4, 5, 23); warp = noise(n, 4, 4, 4, 24); ix = (np.arange(n)[None] + (warp - .5) * 60).astype(int) % n; iy = np.arange(n)[:, None]; long_ = long_[iy, ix]; hair = hair[iy, ix]
    c = np.zeros((n, n, 3), np.float32) + np.array([.42, .028, .028]); c = mix(c, [.20, .006, .010], 1 - ss(.35, .55, long_)); c = mix(c, [.66, .12, .09], ss(.52, .72, hair) * .6); c = mix(c, [.80, .52, .42], ss(.60, .68, long_) * ss(.45, .6, mid) * .75); c = mix(c, [.09, .003, .006], ss(.58, .70, noise(n, 5, 5, 5, 25)) * .85)
    h = long_ * .8 + hair * .3; tear = noise(n, 11, 2, 4, 26)[iy, ix]; tear = (np.argsort(np.argsort(tear, axis=None)).reshape(n, n) / (n * n)).astype(np.float32)
    save('fibre', c ** (1 / 2.2), 88); s = surface(h, .75 + .25 * mid, 5); s[..., 2] = tear; save('fibre_n', s, 92)
fibre()
