"""Paints the forest's textures from scratch (no photos, so nothing to license) into assets/forest/.
Needs numpy and Pillow:  python tools/forest_tex.py [litter bark rock moss]"""
import sys, os, math
import numpy as np
from PIL import Image
OUT = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'assets', 'forest'); os.makedirs(OUT, exist_ok=True)
rng = np.random.default_rng(11)
smooth = lambda a, b, x: (lambda t: t * t * (3 - 2 * t))(np.clip((x - a) / (b - a), 0, 1))
rgb = lambda h: np.array([int(h[i:i + 2], 16) for i in (1, 3, 5)], np.float32) / 255

def blur(a, s):  # wraps round, so everything stays tileable
    f = np.fft.rfft2(a, axes=(0, 1)); fy = np.fft.fftfreq(a.shape[0])[:, None]; fx = np.fft.rfftfreq(a.shape[1])[None]
    k = np.exp(-2 * (math.pi * s) ** 2 * (fx * fx + fy * fy)); return np.fft.irfft2(f * (k if a.ndim == 2 else k[..., None]), s=a.shape[:2], axes=(0, 1)).astype(np.float32)
def noise(n, p, q=None, seed=0):  # tileable value noise, p by q cells
    q = q or p; g = np.random.default_rng(seed + p * 977 + q).random((q, p), np.float32); x = np.arange(n) / n * p; y = np.arange(n) / n * q
    i = x.astype(int); j = y.astype(int); u = x - i; v = y - j; u = (u * u * (3 - 2 * u))[None]; v = (v * v * (3 - 2 * v))[:, None]; a = lambda dj, di: g[np.ix_((j + dj) % q, (i + di) % p)]
    return ((a(0, 0) * (1 - u) + a(0, 1) * u) * (1 - v) + (a(1, 0) * (1 - u) + a(1, 1) * u) * v).astype(np.float32)
def fbm(n, p, o=5, q=None, seed=0, g=.5):
    s = 0; w = 0; a = 1
    for k in range(o):
        if p << k > n: break
        s = s + a * noise(n, p << k, (q or p) << k, seed + k); w += a; a *= g
    return s / w
def normal(h, k):  # height in pixels -> normal map
    dx = (np.roll(h, -1, 1) - np.roll(h, 1, 1)) * .5 * k; dy = (np.roll(h, -1, 0) - np.roll(h, 1, 0)) * .5 * k
    l = np.sqrt(dx * dx + dy * dy + 1); return -dx / l, -dy / l
def save(name, c, size=None, q=86):
    im = Image.fromarray((np.clip(c, 0, 1) * 255 + .5).astype(np.uint8), 'RGB')
    if size: im = im.resize((size, size), Image.LANCZOS)
    im.save(os.path.join(OUT, name + '.webp'), quality=q, method=6); print(name, os.path.getsize(os.path.join(OUT, name + '.webp')) // 1024, 'KB', (c.mean((0, 1)) * 255).round())
def save_n(name, h, k, ao, size, q=88): nx, ny = normal(h, k); save(name, np.dstack([nx * .5 + .5, ny * .5 + .5, ao]), size, q)

# ---- fallen leaves. One tile is 2 m, so a pixel is a millimetre -------------------------------------------------------
def leaf(kind, L, r):
    """outline and veins of one leaf, L pixels long, lying along +y. Returns grids and a mask"""
    S = int(L * .75) + 3; y, x = np.mgrid[-S:S + 1, -S:S + 1].astype(np.float32); t = r.random() * 2 * math.pi; c, s = math.cos(t), math.sin(t)
    u = (x * c + y * s) / L; v = (-x * s + y * c) / L + .5; bend = (r.random() - .5) * .35; u = u + bend * (v - .5) ** 2 - bend * .12  # u across, v stalk to tip
    vv = np.clip(v, 0, 1); w0 = {'beech': .27, 'oak': .23, 'maple': .30, 'birch': .30}[kind] * (.9 + r.random() * .25)
    if kind == 'beech': w = w0 * np.abs(np.sin(math.pi * vv ** .85)) ** .75 * (1 + .03 * np.sin(vv * 75))
    elif kind == 'birch': w = w0 * np.minimum(vv / .18, 1) ** .6 * (1 - vv) ** .75 * 1.35 * (1 + .06 * np.sin(vv * 95))
    elif kind == 'oak': w = w0 * np.abs(np.sin(math.pi * vv ** 1.25)) ** .7 * (.80 + .36 * np.sin(vv * 26 - 1.2) + .10 * np.sign(u) * np.sin(vv * 13))
    else:  # maple: five points
        a = np.arctan2(u, v - .25); d = np.hypot(u, v - .25); k = np.abs(np.cos(a * 2.5 * .98)) ** .8; w = None; m = d < (.17 + .33 * k * np.exp(-(a / 2.0) ** 4)) * (1 + .06 * np.sin(a * 31))
    if w is not None: m = (np.abs(u) < w) & (v > 0) & (v < 1)
    mid = np.exp(-(u / .012) ** 2)
    if kind == 'maple': side = np.exp(-((np.abs(np.sin((np.arctan2(u, v - .25)) * 2.5)) * np.hypot(u, v - .25)) / .012) ** 2)
    else: side = np.exp(-(((vv * 9 - np.abs(u) * 11) % 1 - .5) / .13) ** 2)
    stalk = (np.abs(u - .02 * np.sin(v * 9)) < .009) & (v > -.22) & (v < .05); return S, u, v, m | stalk, np.maximum(mid, side * .55), (w if w is not None else None)
PAL = [('#8f4c24', 5), ('#a65c2c', 5), ('#7a4327', 5), ('#5f3823', 5), ('#94603b', 5), ('#b27a4b', 4), ('#75503a', 4), ('#4b3022', 4), ('#c0803f', 2.0), ('#c98f34', .8), ('#8b3a22', 1.4), ('#a88a68', 2.5), ('#86705c', 1.5)]
def litter():
    n = 2048; r = rng; H = (fbm(n, 8, 7, seed=3) * 14).astype(np.float32); d = fbm(n, 64, 5, seed=9)[..., None]; C = rgb('#2b1d15') * (.6 + d * .9); P = np.array([p for _, p in PAL]); P = P / P.sum(); cols = [rgb(c) for c, _ in PAL]
    grain = noise(n, 256, seed=4) * .5 + noise(n, 512, seed=5) * .5; blot = fbm(n, 32, 4, seed=6); N = 7200
    for i in range(N):
        top = i / N; kind = r.choice(['beech', 'oak', 'maple', 'birch'], p=[.46, .27, .12, .15]); L = r.uniform(58, 104) * (1.12 if kind == 'maple' else 1); S, u, v, m, vein, w = leaf(kind, L, r)
        cx, cy = r.integers(0, n, 2); ix = np.ix_((np.arange(-S, S + 1) + cy) % n, (np.arange(-S, S + 1) + cx) % n); under = H[ix]
        cup = r.uniform(-9, 13); roll = r.uniform(-7, 7); tx, ty = r.uniform(-7, 7, 2); mean = under[m].mean() if m.any() else 0
        h = mean * .72 + under * .28 + 2.0 + (np.abs(u) * 3.4) ** 1.6 * cup + (v - .5) ** 2 * 4 * roll + tx * u * 2 + ty * (v - .5) + vein * -.8 + 2.2 * np.sin(v * 9 + cx) * np.abs(u)
        # its shadow on what lies below, a little down and to the right
        k = 5; sh = np.zeros_like(h); sh[k:, k:] = m[:-k, :-k]; sh2 = np.zeros_like(h); sh2[2:, 2:] = m[:-2, :-2]; a = (1 - .22 * sh - .22 * sh2)[..., None]; C[ix] = np.where(m[..., None], C[ix], C[ix] * a)
        c = cols[r.choice(len(cols), p=P)] * r.uniform(.72, 1.16); g = grain[ix]; b = blot[ix]; dry = (v - .5) * r.uniform(-.25, .25)
        tone = .84 + (g - .5) * .30 + (b - .5) * .75 + dry + vein * r.choice([.16, -.18]) + (h - mean) * .012; q = c * tone[..., None]; edge = smooth(.55, 1, np.abs(u) / np.maximum(w, .02)) if w is not None else 0 * u; q = q * (1 - .24 * edge[..., None]); spots = (b > .66)[..., None]; q = np.where(spots, q * .74, q)
        q = q * (.62 + .38 * min(1, top * 1.5)); C[ix] = np.where(m[..., None], q, C[ix]); H[ix] = np.where(m, h, under)
    for i in range(170):  # twigs
        L = r.uniform(50, 260); t = r.random() * 6.283; w = r.uniform(1.6, 4.2); x0, y0 = r.integers(0, n, 2); S = int(L / 2) + 8; y, x = np.mgrid[-S:S + 1, -S:S + 1].astype(np.float32); u = x * math.cos(t) + y * math.sin(t); v = -x * math.sin(t) + y * math.cos(t) + 5 * np.sin(u / L * 5 + i); m = (np.abs(v) < w * (1 - .5 * (u / L + .5))) & (np.abs(u) < L / 2)
        ix = np.ix_((np.arange(-S, S + 1) + y0) % n, (np.arange(-S, S + 1) + x0) % n); sh = np.zeros(m.shape, bool); sh[6:, 6:] = m[:-6, :-6]; C[ix] = np.where((sh & ~m)[..., None], C[ix] * .55, C[ix]); C[ix] = np.where(m[..., None], rgb(r.choice(['#4a3a2e', '#6b5a4a', '#33261d'])) * (.75 + .5 * grain[ix])[..., None] * (1.15 - .5 * np.abs(v / w))[..., None], C[ix]); H[ix] = np.where(m, H[ix].mean() + 6 + w * np.sqrt(np.clip(1 - (v / w) ** 2, 0, 1)), H[ix])
    ao = np.clip(1 + (H - blur(H, 14)) * .030, .30, 1.0); ao *= np.clip(1 + (H - blur(H, 4)) * .05, .6, 1); C = C * (.45 + .55 * ao[..., None]); C = C * (1 + (blur(C.mean(2), 220).mean() / np.maximum(blur(C.mean(2), 220), .01) - 1)[..., None] * .8)
    m = C.mean(2, keepdims=True); C = m + (C - m) * .92; save('litter', C, None, 80); save_n('litter_n', blur(H, 1.0), .62, ao, 1024, 86)

# ---- cells, for the plates of bark and cracks of rock -------------------------------------------------------------------
def cells(n, p, q, wx, wy, seed):
    r = np.random.default_rng(seed); X, Y = r.random((q, p)), r.random((q, p)); V = r.random((q, p)); y, x = np.mgrid[0:n, 0:n].astype(np.float32) / n; x = (x + wx) * p; y = (y + wy) * q; i, j = np.floor(x).astype(int), np.floor(y).astype(int); f1 = np.full((n, n), 9., np.float32); f2 = f1.copy(); val = f1.copy()
    for dj in (-1, 0, 1):
        for di in (-1, 0, 1):
            a, b = (i + di) % p, (j + dj) % q; d = np.hypot(i + di + X[b, a] - x, j + dj + Y[b, a] - y); c = d < f1; f2 = np.where(c, f1, np.minimum(f2, d)); val = np.where(c, V[b, a], val); f1 = np.where(c, d, f1)
    return f1, f2, val
def bark():
    n = 1024; w = fbm(n, 4, 5, seed=20) - .5; w2 = fbm(n, 8, 5, seed=21) - .5
    f1, f2, v = cells(n, 19, 4, w * .10 + w2 * .07, w2 * .20, 31); g1, g2, v2 = cells(n, 40, 12, w * .10 + w2 * .08, w * .14, 32)
    ridge = smooth(.0, .42, f2 - f1); small = smooth(.0, .30, g2 - g1); streak = fbm(n, 48, 4, 6, seed=23); fine = fbm(n, 64, 4, seed=24)
    H = ridge * .62 + small * .30 * ridge + (streak - .5) * .30 + (fine - .5) * .16 + v * .10; H = (H - H.min()) / (H.max() - H.min()); hi = smooth(.22, .80, H)[..., None]
    C = rgb('#3a3029') * (1 - hi) + rgb('#7b6d60') * hi; C = C * (.84 + .20 * v[..., None] + .16 * v2[..., None]) * (.72 + .56 * streak[..., None]) * (.88 + .24 * fine[..., None])
    red = smooth(.45, .7, fbm(n, 4, 4, seed=25))[..., None]; C = C * (1 - red * np.array([.0, .06, .12])); lich = (smooth(.60, .72, fbm(n, 8, 6, seed=26)) * smooth(.45, .7, H))[..., None]; C = C * (1 - lich * .45) + rgb('#8d9484') * lich * .45
    ao = np.clip(1 + (H - blur(H, 18)) * 1.7, .25, 1); C = C * (.6 + .4 * ao[..., None]); save('bark', C, None, 82); save_n('bark_n', blur(H, .8), 26, ao, 1024, 86)
def rock():
    n = 1024; w = fbm(n, 4, 6, seed=40) - .5; w2 = fbm(n, 6, 6, seed=41) - .5; f1, f2, v = cells(n, 4, 3, w * .35, w2 * .35, 42); crack = 1 - smooth(.0, .035, f2 - f1) * 1.0; crack *= smooth(.42, .58, fbm(n, 4, 4, seed=43))
    big = fbm(n, 4, 7, seed=44); mid = fbm(n, 16, 6, seed=45, g=.62); pit = smooth(.62, .80, fbm(n, 48, 4, seed=46)); H = big * .9 + mid * .55 - pit * .16 - crack * .35
    sp = noise(n, 256, seed=47) * .5 + noise(n, 512, seed=48) * .5; base = smooth(.30, .72, big)[..., None]; C = rgb('#5b5852') * (1 - base) + rgb('#96938b') * base; C = C * (.70 + .60 * mid[..., None]) * (.80 + .40 * sp[..., None]) * (1 - .45 * pit[..., None]) * (1 - .6 * crack[..., None])
    l1 = smooth(.57, .62, fbm(n, 8, 7, seed=50, g=.6))[..., None]; l2 = smooth(.63, .67, fbm(n, 16, 6, seed=51, g=.6))[..., None]; tint = (.75 + .5 * mid)[..., None]; C = C * (1 - .62 * l1) + rgb('#b4b6ab') * tint * .62 * l1; C = C * (1 - .55 * l2) + rgb('#4c4d45') * tint * .55 * l2
    st = smooth(.55, .8, fbm(n, 4, 4, seed=53))[..., None]; C = C * (1 - st * np.array([.02, .08, .18])); ao = np.clip(1 + (H - blur(H, 12)) * 2.2, .35, 1); C = C * (.6 + .4 * ao[..., None]); save('rock', C, None, 82); save_n('rock_n', blur(H, .8), 24, ao, 1024, 86)
def moss():
    n = 512; r = np.random.default_rng(60); H = np.zeros((n, n), np.float32); T = np.zeros((n, n), np.float32)
    for i in range(9000):  # little stars of fronds
        k = r.integers(4, 9); y, x = np.mgrid[-k:k + 1, -k:k + 1]; d = np.hypot(x, y) / k; a = np.arctan2(y, x); s = np.clip(1 - d, 0, 1) * (.6 + .4 * np.cos(a * 6 + r.random() * 6)); ix = np.ix_((np.arange(-k, k + 1) + r.integers(n)) % n, (np.arange(-k, k + 1) + r.integers(n)) % n); z = i / 9000 * .8 + s * .5; m = (s > .12) & (z > H[ix] * .9); H[ix] = np.where(m, z, H[ix]); T[ix] = np.where(m, s + r.random() * .3, T[ix])
    big = fbm(n, 4, 5, seed=61); t = np.clip(T * .75 + (big - .5) * .8 + .12, 0, 1)[..., None]; C = rgb('#23290f') * (1 - t) + rgb('#76803a') * t; dead = smooth(.58, .75, fbm(n, 8, 4, seed=62))[..., None]; C = C * (1 - dead * .5) + rgb('#6b5830') * (.5 + t * .7) * dead * .5; save('moss', C, None, 82)
for f in sys.argv[1:] or ['litter', 'bark', 'rock', 'moss']: globals()[f]()
