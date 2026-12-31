# Models, textures and bakes the shotgun and the pistol: `pip install bpy numpy scikit-image pillow`, then
#   python tools/guns.py <shotgun|pistol> [size]
# Units are millimetres in the game's own axes: x right, y up, the muzzle towards -z.
import bpy, sys, os, json, math, numpy as np
from mathutils import Vector as V
from PIL import Image, ImageDraw, ImageFont
ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..'); WHICH = sys.argv[1]; SIZE = int(sys.argv[2]) if len(sys.argv) > 2 else 2048; OUT = sys.argv[3] if len(sys.argv) > 3 else os.path.join(ROOT, 'assets'); TMP = os.environ.get('TMPDIR', '/tmp')
bpy.ops.wm.read_factory_settings(use_empty=True); scene = bpy.context.scene; scene.render.engine = 'CYCLES'; scene.cycles.device = 'CPU'

# ---------- shapes ----------
parts = []
def mesh(verts, faces, mat, name='p', piece='body', smooth=35):
    m = bpy.data.meshes.new(name); m.from_pydata([tuple(v) for v in verts], [], faces); m.validate(); o = bpy.data.objects.new(name, m); scene.collection.objects.link(o); o['mat'] = mat; o['piece'] = piece; o['smooth'] = smooth
    tidy(o); parts.append(o); return o
def active(o): bpy.ops.object.select_all(action='DESELECT'); o.select_set(True); bpy.context.view_layer.objects.active = o
def tidy(o): active(o); bpy.ops.object.mode_set(mode='EDIT'); bpy.ops.mesh.select_all(action='SELECT'); bpy.ops.mesh.normals_make_consistent(inside=False); bpy.ops.object.mode_set(mode='OBJECT')
def apply(o, m): active(o); bpy.ops.object.modifier_apply(modifier=m.name)
def bevel(o, w, seg=2, ang=30): m = o.modifiers.new('b', 'BEVEL'); m.width = w; m.segments = seg; m.limit_method = 'ANGLE'; m.angle_limit = math.radians(ang); m.use_clamp_overlap = True; apply(o, m); return o
def boole(o, c, op='DIFFERENCE'): m = o.modifiers.new('x', 'BOOLEAN'); m.object = c; m.operation = op; m.solver = 'EXACT'; apply(o, m); parts.remove(c); bpy.data.objects.remove(c); return o
def prism(prof, x0, x1, mat, **k): # prof: (z, y) round the outline
    n = len(prof); v = [(x, y, z) for x in (x0, x1) for z, y in prof]; return mesh(v, [list(range(n)), list(range(2 * n - 1, n - 1, -1))] + [[i, (i + 1) % n, n + (i + 1) % n, n + i] for i in range(n)], mat, **k)
def bar(sect, z0, z1, mat, **k): # sect: (x, y) round the outline
    n = len(sect); v = [(x, y, z) for z in (z0, z1) for x, y in sect]; return mesh(v, [list(range(n)), list(range(2 * n - 1, n - 1, -1))] + [[i, (i + 1) % n, n + (i + 1) % n, n + i] for i in range(n)], mat, **k)
def box(x0, x1, y0, y1, z0, z1, mat='steel', **k): return prism([(z0, y0), (z1, y0), (z1, y1), (z0, y1)], x0, x1, mat, **k)
def lathe(prof, x, y, mat, n=48, axis='z', closed=False, **k): # prof: (r, along)
    v, f = [], []; m = len(prof)
    for i in range(n):
        a = 2 * math.pi * i / n
        for r, t in prof: c, s = r * math.cos(a), r * math.sin(a); v.append((x + c, y + s, t) if axis == 'z' else (t, y + s, x + c))
    for i in range(n):
        for j in range(m if closed else m - 1): a, b = i * m + j, ((i + 1) % n) * m + j; c = (j + 1) % m; f.append([a, b, ((i + 1) % n) * m + c, i * m + c])
    if not closed:
        for j in (0, m - 1):
            if prof[j][0] > 1e-6: f.append([i * m + j for i in range(n)])
    o = mesh(v, f, mat, **k); active(o); bpy.ops.object.mode_set(mode='EDIT'); bpy.ops.mesh.select_all(action='SELECT'); bpy.ops.mesh.remove_doubles(threshold=.001); bpy.ops.mesh.normals_make_consistent(inside=False); bpy.ops.object.mode_set(mode='OBJECT'); return o
def rod(r, z0, z1, x, y, mat, c=.5, n=48, **k): return lathe([(r - c, z0), (r, z0 + c), (r, z1 - c), (r - c, z1)], x, y, mat, n, **k)
def pin(r, x0, x1, z, y, mat, c=.3, n=24, **k): return lathe([(r - c, x0), (r, x0 + c), (r, x1 - c), (r - c, x1)], z, y, mat, n, axis='x', **k)
def spline(pts, per=10): # closed Catmull-Rom; a point given as (z, y, 1) stays a corner
    out = []; n = len(pts)
    for i in range(n):
        p0, p1, p2, p3 = [np.array(pts[(i + k) % n][:2], float) for k in (-1, 0, 1, 2)]; a, b = len(pts[i]) > 2, len(pts[(i + 1) % n]) > 2
        t1 = (p2 - p1) if a else (p2 - p0) / 2; t2 = (p2 - p1) if b else (p3 - p1) / 2; k = 1 if a and b else per
        for j in range(k): t = j / k; out.append(tuple((2 * t**3 - 3 * t**2 + 1) * p1 + (t**3 - 2 * t**2 + t) * t1 + (-2 * t**3 + 3 * t**2) * p2 + (t**3 - t**2) * t2))
    return out
def far2(poly, Z, Y): # signed distance to an outline
    d = np.full(Z.shape, 1e9); ins = np.zeros(Z.shape, bool); n = len(poly)
    for i in range(n):
        (ax, ay), (bx, by) = poly[i], poly[(i + 1) % n]; ex, ey = bx - ax, by - ay; wx, wy = Z - ax, Y - ay; t = np.clip((wx * ex + wy * ey) / (ex * ex + ey * ey + 1e-12), 0, 1); d = np.minimum(d, (wx - ex * t)**2 + (wy - ey * t)**2)
        c = ((ay > Y) != (by > Y)) & (Z < (bx - ax) * (Y - ay) / (by - ay + 1e-12) + ax); ins ^= c
    return np.where(ins, -1, 1) * np.sqrt(d)
def carved(outline, half, R, mat, tris, step=1.4, z=(-1e9, 1e9), lip=1.0, inner=None, **k): # a rounded slab: half(z, y) is how thick it is, R how round its edge
    from skimage.measure import marching_cubes
    P = np.array(outline); lo = np.maximum(P.min(0) - 5, [z[0] - 5, -1e9]); hi = np.minimum(P.max(0) + 5, [z[1] + 5, 1e9]); W = 30; ax = [np.arange(-W, W + step, step), np.arange(lo[1], hi[1] + step, step), np.arange(lo[0], hi[0] + step, step)]
    Y, Z = np.meshgrid(ax[1], ax[2], indexing='ij'); s = far2(outline, Z, Y); H = half(Z, Y); X = np.abs(ax[0])[:, None, None]; r = R(Z, Y) if callable(R) else R
    a, b = s[None] + r, X - H[None] + np.minimum(r, H)[None] if callable(R) else X - H[None] + min(R, 99); d = np.minimum(np.maximum(a, b), 0) + np.sqrt(np.maximum(a, 0)**2 + np.maximum(b, 0)**2) - r
    for e in (z[0] - Z, Z - z[1]):
        if np.isfinite(e).all() and abs(e).max() < 1e6: p, q = d + lip, e[None] + lip; d = np.minimum(np.maximum(p, q), 0) + np.sqrt(np.maximum(p, 0)**2 + np.maximum(q, 0)**2) - lip
    if inner: d = np.maximum(d, inner - X)
    v, f, _, _ = marching_cubes(d, 0, spacing=(step,) * 3); v += [ax[0][0], ax[1][0], ax[2][0]]; o = mesh(v, f.tolist(), mat, smooth=60, **k); m = o.modifiers.new('s', 'SMOOTH'); m.factor = .5; m.iterations = 2; apply(o, m); m = o.modifiers.new('d', 'DECIMATE'); m.ratio = min(1, tris / len(o.data.polygons)); apply(o, m); return o
def arc(cx, cy, r, a0, a1, n=8): return [(cx + r * math.cos(math.radians(a0 + (a1 - a0) * i / n)), cy + r * math.sin(math.radians(a0 + (a1 - a0) * i / n))) for i in range(n + 1)]
def screw(r, x, z, y, side, turn=20, mat='bright'):
    o = pin(r, min(x, x + side * 1.4), max(x, x + side * 1.4), z, y, mat); a = math.radians(turn); c, s = math.cos(a), math.sin(a); w, l = .45, r + 1; q = [(z + c * i * l - s * j * w, y + s * i * l + c * j * w) for i, j in ((-1, -1), (1, -1), (1, 1), (-1, 1))]; e = x + side * 1.4
    return boole(o, prism(q, min(e - side * .8, e + side), max(e - side * .8, e + side), mat))

def shotgun():
    B, T = 36, 6 # heights of the barrel and the magazine tube
    # barrel: a gentle taper, a crowned muzzle and a real hole down the middle
    lathe([(9.2, -470), (9.2, -543.6), (9.7, -544.6), (10.6, -545), (11.0, -544.4), (11.1, -543), (11.3, -430), (12.0, -250), (13.4, -140), (13.6, -108), (9.2, -108)], 0, B, 'blued', 56)
    lathe([(0, -471), (9.6, -471)], 0, B, 'dark', 24)
    # ventilated rib and bead
    box(-3.6, 3.6, 50.2, 52.4, -538, -110, 'matte')
    for i in range(16): z = -532 + i * 27.4; box(-2.6, 2.6, B + 10.5, 50.4, z, z + 9, 'blued')
    lathe([(0, 56.6 - 52), (1.1, 56.3 - 52), (1.75, 55 - 52), (1.6, 53.4 - 52), (1.0, 52.6 - 52), (1.0, 51.5 - 52)], 0, 0, 'brass', 20); o = parts[-1]
    for v in o.data.vertices: x, y, z = v.co; v.co = (x, 52 + z, -531 + y)
    tidy(o)
    # magazine tube, its knurled cap, and the ring that ties it to the barrel
    rod(12.6, -462, -105, 0, T, 'blued', n=52); lathe([(0, -485.5), (5, -485), (8.5, -483.5), (9.5, -481.5), (13.4, -480), (13.9, -479.2), (13.9, -463.4), (13.4, -462.6), (12, -462.4)], 0, T, 'knurl', 52)
    ring = bar(arc(0, T, 15.4, 200, 340, 14) + arc(0, B, 13.6, -8, 188, 18), -455, -441, 'blued'); bevel(ring, .9, 2)
    pin(1.6, -2.6, 2.6, -478, T - 14.5, 'blued'); lathe([(1.5, -480.2), (4.4, -480.2), (4.4, -476.2), (1.5, -476.2)], 0, T - 17.5, 'blued', 24, closed=True)
    # receiver: side view crossed with end view
    r = prism(spline([(-112, -13, 1), (-112, 52.6, 1), (30, 52.6), (46, 50.5), (57, 45), (64, 36), (66, 20), (66, -13, 1)], 6), -20, 20, 'receiver')
    boole(r, bar([(-13.6, -13.4), (13.6, -13.4)] + arc(14.0, -10.8, 2.5, -90, 0, 5) + arc(4.5, 41, 12.0, 0, 90, 12) + arc(-4.5, 41, 12.0, 90, 180, 12) + arc(-14.0, -10.8, 2.5, 180, 270, 5), -130, 80, 'receiver'), 'INTERSECT'); bevel(r, .7, 2, 40)
    c = prism([(-72, 23), (-70, 21), (-6, 21), (-4, 23), (-4, 41), (-8, 45), (-68, 45), (-72, 41)], 6, 30, 'receiver'); boole(r, c) # ejection port
    c = prism([(-104, -20), (-104, -9), (-52, -9), (-49, -20)], -9.6, 9.6, 'receiver'); boole(r, c) # loading port
    rod(12.2, -74, -3, 0, 33, 'bright', n=40); box(9, 13.4, 27, 31.5, -52, -20, 'bright'); prism([(-71, 35), (-52, 35), (-50, 38), (-71, 39)], 9.5, 12.8, 'bright') # bolt and its extractor
    o = prism([(-103, -10.5), (-60, -10.5), (-51, -11.4), (-51, -8.4), (-103, -8.4)], -8.6, 8.6, 'bright'); bevel(o, .5)
    for z, y in ((-28, -3.5), (28, -3.5), (-90, 6)): pin(2.7, -17.0, 17.0, z, y, 'bright')
    screw(3.6, -16.4, 46, 24, -1, 35, 'blued')
    # trigger group
    g = prism(spline([(-33, -12.6, 1), (-30, -17), (-26, -31), (-17, -39), (-2, -41), (18, -40), (34, -35), (43, -24), (52, -17), (78, -14.5), (80, -12.6, 1)], 8), -5.6, 5.6, 'alloy')
    boole(g, prism(spline([(-25, -15.6), (-21, -29), (-14, -35.4), (-1, -37.6), (17, -36.6), (30, -31.5), (36, -22), (35, -16), (16, -14.8), (-9, -14.8)], 8), -20, 20, 'alloy')); bevel(g, 1.3, 3)
    o = box(-9.5, 9.5, -14.6, -12.4, -50, 66, 'alloy'); bevel(o, .8)
    t = prism(spline([(9, -12), (8.5, -19), (6, -26), (1.5, -31.5), (3, -33.6), (7.5, -31), (12, -25), (14.5, -18), (16, -12)], 6), -3.1, 3.1, 'bright'); bevel(t, 1.0, 3)
    pin(3.4, -8.2, 8.2, 42, -19.5, 'alloy'); pin(3.6, 8.0, 8.5, 42, -19.5, 'red')
    # stock
    line = spline([(50, 42), (68, 33), (84, 22.5), (100, 13.5), (115, 10), (130, 12), (146, 16.5), (163, 18), (200, 14.5), (270, 5), (354, -7, 1), (360, -131, 1), (325, -121), (265, -101), (212, -80), (182, -67), (163, -56), (152, -49.5), (146, -52.5, 1), (114, -68.5, 1), (106, -58.5), (97, -43.5), (86, -28), (76, -17), (60, -11.5), (44, -5)], 9)
    wide = lambda z, y: 13.6 + 3.2 * np.clip((z - 65) / 14, 0, 1) + 3.4 * np.clip((z - 135) / 190, 0, 1); soft = lambda z, y: 13.4 + 2.0 * np.clip((z - 65) / 14, 0, 1) + 2.0 * np.clip((z - 150) / 150, 0, 1) - 7.5 * np.clip((z * .66 - y * .75 - 104) / 24, 0, 1) * np.clip((160 - z) / 12, 0, 1)
    carved(line, wide, soft, 'walnut', 7500, step=1.3, z=(-1e9, 338), lip=.6); carved(line, wide, soft, 'spacer', 500, z=(338.1, 340.4), lip=.2); carved(line, wide, soft, 'rubber', 2600, z=(340.5, 358), lip=3)
    # the cap on the end of the grip, square to it
    a = math.atan2(16, 32); c, s = math.cos(a), math.sin(a)
    for mat, k, lo, hi in (('spacer', 1.0, -1.2, 1.2), ('blued', .985, 1.0, 3.6)):
        o = bar([(15.4 * k * math.cos(t), 18.6 * k * math.sin(t)) for t in np.linspace(0, 2 * math.pi, 48, endpoint=False)], lo, hi, mat); bevel(o, .7 if hi > 2 else .2, 2)
        for v in o.data.vertices: x, y, z = v.co; v.co = (x, -60.5 + y * s - z * c, 128.6 + y * c + z * s)
        tidy(o)
    o = pin(3, -2.5, 2.5, 292, -110, 'blued'); lathe([(2.2, -2), (5.4, -2), (5.4, 2), (2.2, 2)], 292, -115, 'blued', 24, axis='x', closed=True)
    # fore-end: its own piece, round its own middle
    p = [(13.0, -62)]; p += [(19.5, -62), (22.4, -60.8), (23.6, -58)]
    for i in range(8): c = -47.6 + i * 13.6; p += [(24.6, c - 4.6), (24.9, c - 2.6), (24.9, c + 2.6), (24.6, c + 4.6), (22.3, c + 6.0), (22.0, c + 6.8), (22.3, c + 7.6)]
    p += [(24.2, 59.5), (22.6, 61.4), (19.5, 62), (13.0, 62)]; f = lathe(p, 0, 0, 'forewood', 56, piece='pump'); k = rod(15.2, -90, 90, 0, B - T, 'forewood', n=48, piece='pump'); boole(f, k); boole(f, rod(13.1, -90, 90, 0, 0, 'forewood', n=40, piece='pump'))
    lathe([(13.0, -64.4), (18.0, -64.4), (18.6, -63.8), (18.6, -61.5), (13.0, -61.5)], 0, 0, 'blued', 40, closed=True, piece='pump')
    for s in (-1, 1): o = box(min(s * 12.2, s * 14.4), max(s * 12.2, s * 14.4), 4, 11.5, 55, 205, 'bright', piece='pump'); bevel(o, .4)

def pistol():
    B = 28 # height of the bore
    s = bar([(-11.7, 13.6), (11.7, 13.6), (11.7, 29)] + arc(4.2, 32.2, 7.5, 0, 90, 10) + arc(-4.2, 32.2, 7.5, 90, 180, 10) + [(-11.7, 29)], -142, 46, 'slide', piece='slide'); [boole(s, prism(spline([(-160, 21.5, 1), (-112, 21.5), (-101, 20.5), (-95, 17), (-91, 10, 1), (-160, 10, 1)], 6), *sorted((k * 10.4, k * 20)), 'slide', piece='slide')) for k in (-1, 1)]; bevel(s, .9, 3, 40)
    boole(s, prism([(-60, 25.5), (-14, 25.5), (-12, 27.5), (-12, 50), (-60, 50)], -2.5, 20, 'slide', piece='slide')); boole(s, rod(9.7, -150, -13, 0, B, 'slide', n=48, piece='slide'))
    # the spring's housing under the front, and scallops either side of it
    h = bar([(-8.6, 16), *arc(0, 14.6, 8.6, 180, 360, 20), (8.6, 16)], -141.2, -89, 'slide', piece='slide'); bevel(h, .8, 2, 40); boole(h, rod(6.4, -150, -80, 0, 14.6, 'slide', n=36, piece='slide'))
    lathe([(7.35, -143.8), (8.6, -143.8), (9.4, -143), (9.7, -141), (9.7, -120), (7.35, -120)], 0, B, 'bright', 48, closed=True, piece='slide'); lathe([(0, -142.4), (3.6, -142.4), (3.9, -142.9), (5.4, -142.9), (6.2, -142), (6.2, -100)], 0, 14.6, 'blued', 36, piece='slide')
    # sights
    o = prism([(28, 38.6), (30, 43.4), (36.5, 43.8), (38, 38.6)], -7.5, 7.5, 'slide', piece='slide'); bevel(o, .9, 2); boole(o, box(-1.5, 1.5, 41.4, 50, 10, 50, 'slide', piece='slide'))
    o = prism(spline([(-134, 38.8, 1), (-132, 42.4), (-128, 43.8), (-124, 42.6), (-121, 38.8, 1)], 5), -1.2, 1.2, 'slide', piece='slide'); bevel(o, .35)
    o = prism([(-14, 31), (17, 31), (17, 34), (-14, 34)], 10.8, 12.3, 'bright', piece='slide'); bevel(o, .35) # extractor
    # barrel and its chamber
    lathe([(5.75, -70), (5.75, -145.2), (6.1, -145.9), (6.9, -146), (7.25, -145.5), (7.25, -66), (9.3, -62), (9.3, -14), (5.75, -14)], 0, B, 'bright', 48); lathe([(0, -80), (6.2, -80)], 0, B, 'dark', 20); o = box(-7.5, 7.5, 30, 37.6, -59, -13.5, 'bright'); bevel(o, 1.6, 3)
    # frame
    f = prism(spline([(-88, 13.4, 1), (-88, 5.5, 1), (-85, 2.4), (-70, 1.6), (-46, 1.6, 1), (-8, 1.0, 1), (-1, -4), (2.5, -14), (6, -27), (24, -88, 1), (73, -88, 1), (67, -66), (57, -36), (52.4, -19), (54.5, -6), (63, -.5), (68.5, 4.2), (67.5, 7.6), (60, 8.6), (52, 10.4), (47.5, 13.4, 1)], 7), -11.0, 11.0, 'frame'); bevel(f, 2.4, 4, 40)
    g = prism(spline([(-45, 3, 1), (-46.6, -4), (-46.4, -14), (-41.5, -22.4), (-31, -26.0), (-10, -25.8), (2, -22), (8, -18), (8, 3, 1)], 8), -5.6, 5.6, 'frame'); boole(g, prism(spline([(-41, -.2), (-42.6, -6), (-42.2, -13.5), (-38, -19.6), (-30, -22.4), (-11, -22.0), (-2.5, -17), (-1.5, -7), (-5, -.2)], 8), -20, 20, 'frame')); bevel(g, 1.4, 3)
    boole(f, prism(spline([(-41, .2), (-42.6, -6), (-42.2, -13.5), (-38, -19.6), (-30, -22.4), (-11, -22.0), (-2.5, -17), (-1.5, -7), (-5, .2)], 8), -20, 20, 'frame'))
    t = prism(spline([(0, .8), (-9.5, .8), (-10.6, -5), (-9.4, -11.5), (-12.0, -18.4), (-10.4, -19.8), (-5.5, -18), (-1.5, -14), (0, -7)], 7), -3.5, 3.5, 'frame'); bevel(t, .9, 3)
    for s in (-1, 1): boole(f, lathe([(8.4, s * 8.6), (10.4, s * 9.2), (12.2, s * 12)], 1.5, -8.5, 'frame', 40, axis='x')) # room for the trigger finger
    # hammer, grip safety, magazine
    h = prism(spline([(44, 12), (46, 24), (48, 32), (53, 37), (61, 40.5), (64.5, 40), (64, 37.6), (58, 34), (55, 29), (55, 20), (56, 12)], 7), -3.4, 3.4, 'frame'); bevel(h, .7, 2); o = box(-4.6, 4.6, 38.2, 41.0, 58, 64.6, 'ribbed'); bevel(o, 1.0, 2)
    o = prism(spline([(52, 4), (60, 6.5), (69, 7.2), (71, 4.6), (64, -1), (57.4, -7), (56.6, -19), (59.6, -33), (52, -33), (46, -12)], 6), -7.2, 7.2, 'frame'); bevel(o, 1.4, 3)
    o = prism([(26, -87), (70.5, -87), (75, -92.0), (18.5, -92.0), (18.5, -89.6), (25, -89.6)], -8.8, 8.8, 'blued'); bevel(o, 1.2, 2)
    o = prism(spline([(58, -44), (69, -84), (74.5, -84), (74, -72), (69.5, -56), (60, -40)], 5), -6.2, 6.2, 'housing'); bevel(o, .7, 2)
    # controls on the left, and where their pins come out on the right
    o = prism(spline([(18, 10), (18, 14.4), (8, 14.8), (-8, 13.4), (-20, 11.6), (-21, 7), (-12, 5.4), (0, 8.6)], 6), -13.6, -10.6, 'blued'); bevel(o, .6, 2); pin(2.7, -13.0, 12.0, -15, 8.6, 'frame'); o = box(-16.2, -12, 9.6, 14.6, 7, 17.5, 'ribbed'); bevel(o, .9, 3)
    o = prism(spline([(54, 5), (54, 11.8), (44, 13), (30, 13), (29, 9.4), (42, 7.6), (47, 3)], 6), -13.0, -10.8, 'blued'); bevel(o, .5, 2); o = prism([(27.5, 9.6), (44, 9.0), (44, 13.2), (27.5, 13.4)], -17.6, -12.4, 'ribbed'); bevel(o, 1.0, 3)
    pin(3.7, -13.8, 11.6, 10.5, -10.5, 'button', .7); pin(1.9, -11.8, 11.8, 49.5, 6, 'bright'); pin(1.6, -11.5, 11.5, 63.5, -74, 'bright')
    # walnut grips
    g = carved(spline([(10.4, -17), (11, -13), (20, -9.0), (40, -7), (48.6, -10), (47.4, -19), (52.5, -38), (61, -64), (66.6, -83.5), (64, -86), (34, -86), (28.0, -84), (18.4, -52)], 8), lambda z, y: 16.9 - .010 * np.abs(z - 38)**1.5 * .5, 3.4, 'grip', 5200, step=.9, inner=10.6)
    for z, y in ((22.6, -20), (52.4, -76)):
        for s in (-1, 1): screw(3.1, s * 15.6, z, y, s, 25 + 40 * s)
{'shotgun': shotgun, 'pistol': pistol}[WHICH]()

# ---------- one mesh a piece, sharing one sheet ----------
mats = {}
for o in parts:
    n = o['mat']; m = mats.setdefault(n, bpy.data.materials.new(n)); o.data.materials.clear(); o.data.materials.append(m); o.data.polygons.foreach_set('material_index', [0] * len(o.data.polygons)); o.data.polygons.foreach_set('use_smooth', [True] * len(o.data.polygons)); o.data.set_sharp_from_angle(angle=math.radians(o['smooth']))
    w = o.modifiers.new('w', 'WEIGHTED_NORMAL'); w.keep_sharp = True; w.weight = 60; apply(o, w)
pieces = {}
groups = {name: [o for o in parts if o['piece'] == name] for name in dict.fromkeys(o['piece'] for o in parts)}
for name, L in groups.items():
    bpy.ops.object.select_all(action='DESELECT'); [o.select_set(True) for o in L]; bpy.context.view_layer.objects.active = L[0]
    if len(L) > 1: bpy.ops.object.join()
    o = bpy.context.view_layer.objects.active; o.name = name; pieces[name] = o
bpy.ops.object.select_all(action='DESELECT'); [o.select_set(True) for o in pieces.values()]; bpy.ops.object.mode_set(mode='EDIT'); bpy.ops.mesh.select_all(action='SELECT')
bpy.ops.uv.smart_project(angle_limit=math.radians(62), island_margin=.0, area_weight=.3, correct_aspect=True); bpy.ops.uv.average_islands_scale(); bpy.ops.uv.pack_islands(margin=5 / 2048, rotate=True, shape_method='CONCAVE'); bpy.ops.object.mode_set(mode='OBJECT')
print(WHICH, {n: len(o.data.loop_triangles) or sum(len(p.vertices) - 2 for p in o.data.polygons) for n, o in pieces.items()})

# ---------- materials ----------
class X: # a value in a node tree, with arithmetic
    def __init__(s, t, k): s.t, s.k = t, k
    def m(s, op, *a, clamp=False):
        n = s.t.nodes.new('ShaderNodeMath'); n.operation = op; n.use_clamp = clamp
        for i, v in enumerate((s, *a)): (s.t.links.new(v.k, n.inputs[i]) if isinstance(v, X) else setattr(n.inputs[i], 'default_value', v))
        return X(s.t, n.outputs[0])
    def __add__(s, o): return s.m('ADD', o)
    __radd__ = __add__
    def __sub__(s, o): return s.m('SUBTRACT', o)
    def __rsub__(s, o): return s.m('MULTIPLY', -1).m('ADD', o)
    def __mul__(s, o): return s.m('MULTIPLY', o)
    __rmul__ = __mul__
    def __truediv__(s, o): return s.m('DIVIDE', o)
    def abs(s): return s.m('ABSOLUTE')
    def max(s, o): return s.m('MAXIMUM', o)
    def min(s, o): return s.m('MINIMUM', o)
    def step(s, a, b): # 0 at a, 1 at b
        n = s.t.nodes.new('ShaderNodeMapRange'); n.interpolation_type = 'SMOOTHSTEP'; s.t.links.new(s.k, n.inputs[0]); f = b < a; n.inputs[1].default_value, n.inputs[2].default_value = (b, a) if f else (a, b); n.inputs[3].default_value, n.inputs[4].default_value = (1, 0) if f else (0, 1); return X(s.t, n.outputs[0])
    def tri(s): return ((s.m('FRACT') - .5).abs()) * 2 # 1 at whole numbers, 0 between them
class Mat:
    def __init__(s, m):
        s.m = m; m.use_nodes = True; s.t = m.node_tree; s.t.nodes.clear(); c = s.t.nodes.new('ShaderNodeTexCoord'); s.pos = c.outputs['Object']; q = s.t.nodes.new('ShaderNodeSeparateXYZ'); s.t.links.new(s.pos, q.inputs[0]); s.x, s.y, s.z = [X(s.t, q.outputs[i]) for i in range(3)]; g = s.t.nodes.new('ShaderNodeNewGeometry'); r = s.t.nodes.new('ShaderNodeSeparateXYZ'); s.t.links.new(g.outputs['Normal'], r.inputs[0]); s.nx, s.ny, s.nz = [X(s.t, r.outputs[i]) for i in range(3)]; s.normal = g.outputs['Normal']
    def vec(s, x, y, z):
        n = s.t.nodes.new('ShaderNodeCombineXYZ')
        for i, v in enumerate((x, y, z)): (s.t.links.new(v.k, n.inputs[i]) if isinstance(v, X) else setattr(n.inputs[i], 'default_value', v))
        return n.outputs[0]
    def noise(s, scale, detail=4, rough=.55, stretch=(1, 1, 1), warp=0, at=0):
        n = s.t.nodes.new('ShaderNodeTexNoise'); n.inputs['Scale'].default_value = scale; n.inputs['Detail'].default_value = detail; n.inputs['Roughness'].default_value = rough; n.inputs['Distortion'].default_value = warp; s.t.links.new(s.vec(s.x * stretch[0] + at, s.y * stretch[1], s.z * stretch[2]), n.inputs['Vector']); return X(s.t, n.outputs[0])
    def edges(s, r=.8): # how close to an edge that sticks out
        b = s.t.nodes.new('ShaderNodeBevel'); b.samples = 8; b.inputs['Radius'].default_value = r; d = s.t.nodes.new('ShaderNodeVectorMath'); d.operation = 'DOT_PRODUCT'; s.t.links.new(b.outputs[0], d.inputs[0]); s.t.links.new(s.normal, d.inputs[1]); return (1 - X(s.t, d.outputs['Value'])) * s.open(2.5).step(.35, .75)
    def open(s, dist=8): n = s.t.nodes.new('ShaderNodeAmbientOcclusion'); n.samples = 8; n.inputs['Distance'].default_value = dist; return X(s.t, n.outputs['AO'])
    def mix(s, a, b, k): # colours
        n = s.t.nodes.new('ShaderNodeMix'); n.data_type = 'RGBA'; I = [i for i in n.inputs if i.enabled]
        for i, v in zip(I, (k, a, b)):
            if isinstance(v, X): s.t.links.new(v.k, i)
            elif isinstance(v, float): i.default_value = v
            elif isinstance(v, (tuple, list)): i.default_value = (*v, 1)
            else: s.t.links.new(v, i)
        return [o for o in n.outputs if o.enabled][0]
    def picture(s, im, u, v): n = s.t.nodes.new('ShaderNodeTexImage'); n.image = im; n.extension = 'CLIP'; s.t.links.new(s.vec(u, v, 0), n.inputs[0]); return X(s.t, n.outputs[0])
    def done(s, color, rough, metal, height=None, round=.45): s.color, s.rough, s.metal, s.height, s.round = color, rough, metal, height, round
def lettering(name, lines, w, h): # words to stamp into the steel
    f = os.path.join(TMP, name + '.png'); im = Image.new('L', (w * 40, h * 40), 0); d = ImageDraw.Draw(im)
    for t, x, y, s in lines: d.text((x * 40, y * 40), t, fill=255, font=ImageFont.truetype(FONT, int(s * 40)))
    im.save(f); i = bpy.data.images.load(f); i.colorspace_settings.name = 'Non-Color'; return i
FONT = next(p for p in ('/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf', '/usr/share/fonts/truetype/liberation/LiberationSans-Bold.ttf', '/usr/share/fonts/truetype/freefont/FreeSansBold.ttf') if os.path.exists(p))

def steel(M, base, rough, worn=1.0, height=None, bare=(.56, .55, .53), grain=(1, 1, .06), stamp=None):
    big, mid, fine = M.noise(.035, 5, .6), M.noise(.35, 6, .65, at=40), M.noise(3.2, 3, .6, grain, at=9); e = M.edges(1.0); wear = ((e * 9 + (mid - .5) * 1.5) * worn).step(.42, .95)
    scr = M.noise(.9, 2, .5, (1, .12, .9), 1.2, 71).step(.735, .76).max(M.noise(1.3, 2, .5, (.4, 1, .08), .8, 13).step(.75, .77)) * .55 * worn; rub = big.step(.56, .75) * .16 * worn; k = wear.max(scr).max(rub); dirt = M.open(3).step(.75, .3)
    c = M.mix(M.mix(tuple(x * .8 for x in base), tuple(x * 1.25 for x in base), mid.step(.3, .7)), bare, k); c = M.mix(c, (.030, .024, .018), dirt * .75)
    if stamp: c = M.mix(c, (.012, .012, .012), stamp * .8)
    r = rough + (big - .5) * .34 + (mid - .5) * .16 + (fine - .5) * .10 - wear * .06 + scr * .08 + dirt * .35; h = fine * .012 + mid * .006 - scr * .03
    if stamp: h = h - stamp * .28
    if height: h = h + height
    M.done(c, r.max(.14).min(.95), 1 - dirt * .45, h)
def walnut(M, height=None, hold=None, gloss=.36, tone=None, deep=.68):
    # growth rings cut at a slant, with long pores in them
    wob = M.noise(.012, 3, .5, (1, 1, .35)) * 5.2 + M.noise(.06, 4, .55, (1, 1, .22), at=31) * 1.5; ring = (M.x * .055 + M.y * .085 + M.z * .010 + wob).tri(); fig = M.noise(.10, 5, .6, (1, 1, .10), 1.5, 5); fib = M.noise(1.1, 5, .7, (1, 1, .030), at=77); pore = M.noise(1.9, 3, .6, (1, 1, .035), .3, 19).step(.60, .70)
    c = M.mix((.105, .040, .014), (.36, .165, .062), ring.step(.05, .95) * .55 + fig * .45); c = M.mix(c, (.055, .020, .008), ring.step(.80, .99) * .6); c = M.mix(c, (.45, .22, .09), fib.step(.52, .75) * .35); c = M.mix(c, (.030, .011, .005), pore * .75)
    dirt = M.open(4).step(.8, .35); e = (M.edges(1.4) * 6 + (M.noise(.3, 5, .6, at=3) - .5)).step(.45, 1.0); dent = M.noise(.16, 2, .4, at=55).step(.70, .80); c = M.mix(c, (.50, .27, .13), e * .45); c = M.mix(c, (.022, .010, .005), dirt * .7)
    if hold: c = M.mix(c, (.045, .018, .008), hold * .45)
    r = gloss + (M.noise(.05, 5, .6, at=12) - .5) * .30 + pore * .22 + dirt * .3 + e * .12; h = fib * .020 - pore * .055 - dent * .12
    if tone: c = M.mix(c, tone, deep)
    if hold: r = r + hold * .12
    if height: h = h + height
    M.done(c, r.max(.2).min(.95), M.x * 0, h)
def diamonds(M, pitch, slant=.55): # cut checkering: rows of little pyramids
    u, v = (M.z + M.y * slant) / pitch, (M.z - M.y * slant) / pitch; return 1 - u.tri().max(v.tri())
def plain(M, c, r, metal=0, height=None, grit=.02): n = M.noise(1.6, 4, .7); d = M.open(4).step(.8, .3); M.done(M.mix(M.mix(c, tuple(x * 1.5 + .01 for x in c), n.step(.35, .75)), (.02, .017, .014), d * .6), r + (n - .5) * .2 + (M.noise(.05, 4, .6) - .5) * .2, M.x * 0 + metal, (n * grit + height) if height else n * grit)
def side(M, k): return (M.nx * k).step(.6, .9)

Mats = []
BLUE, DEEP, GREY = (.095, .102, .120), (.060, .062, .068), (.158, .150, .138); BLUE = GREY; BROWN = (.050, .021, .015)
for n, m in mats.items():
    M = Mat(m); Mats.append(M)
    if n in ('blued', 'receiver', 'slide', 'frame'):
        stamp = h = None
        if n == 'receiver':
            im = lettering('r', [('CHECKER MONKE ARMS CO.', 2, 3, 5.4), ('MODEL 12  PUMP ACTION', 2, 10.5, 4.0), ('12 GA.  2-3/4 & 3 IN.', 2, 16, 3.4)], 90, 22); a = M.picture(im, (M.z + 100) / 90, (M.y - 18) / 22) * side(M, -1); im2 = lettering('n', [('CM 081226', 1, 1, 4)], 34, 7); stamp = a.max(M.picture(im2, (18 - M.z) / 34, (M.y + 9.5) / 7) * side(M, 1))
        if n == 'slide':
            cut = M.z.step(8, 8.3) * M.z.step(43.2, 42.9) * M.y.step(36.5, 35.5) * M.nx.abs().step(.45, .7); h = cut * (M.z / 1.9).tri().step(.25, .75) * -.75
        if n == 'frame': im = lettering('f', [('No. CM45 0812', 0, .6, 3.2)], 30, 5); stamp = M.picture(im, (-52 - M.z) / 30, (M.y - 5.2) / 5) * side(M, 1)
        steel(M, BLUE, {'frame': .40, 'slide': .38, 'receiver': .37}.get(n, .34), {'frame': 1.0, 'slide': 1.1, 'blued': .8, 'receiver': 1.1}.get(n, .9), h, stamp=stamp)
    elif n == 'matte': steel(M, (.10, .098, .094), .58, .5, ((M.z / 1.5).tri().step(.3, .8) * M.ny.step(.8, .95)) * -.22)
    elif n == 'bright': steel(M, (.50, .49, .47), .28, .25, bare=(.66, .65, .62))
    elif n == 'alloy': steel(M, (.105, .103, .098), .46, 1.1, bare=(.50, .50, .50))
    elif n == 'button': steel(M, (.5, .49, .46), .36, .4, diamonds(M, 1.3, 1) * .25)
    elif n == 'housing': steel(M, DEEP, .45, .7, diamonds(M, 1.5, 1) * .3)
    elif n == 'ribbed': steel(M, BLUE, .38, .9, ((M.z / 1.3).tri().step(.3, .8)) * -.35)
    elif n == 'knurl':
        a = M.x.m('ARCTAN2', M.y - 6) * (13.9 / 1.5); k = M.z.step(-478.6, -478) * M.z.step(-464, -464.6); steel(M, BLUE, .34, .9, k * (1 - (a + M.z / 1.5).tri().max((a - M.z / 1.5).tri())) * .45)
    elif n == 'brass': steel(M, (.72, .47, .17), .26, .2, bare=(.85, .62, .28))
    elif n == 'walnut': # cut checkering on both sides of the grip, with a plain border
        a, b = M.z * .66 - M.y * .75 - 75.7, M.z * .75 + M.y * .66 - 66.4; d = (b + 14.5).min(13.5 - b).min(a * .85 + b * .5 + 18).min(a * .85 - b * .5 + 18).min(27 - a); inside = d.step(1.4, 1.8) * M.nx.abs().step(.25, .5); line = d.step(-.2, .1) * d.step(1.2, .9) * M.nx.abs().step(.25, .5); u, v = (a + b * .55) / 1.9, (a - b * .55) / 1.9
        walnut(M, inside * ((1 - u.tri().max(v.tri())) * .85 - .55) - line * .35, inside, .42, (.050, .019, .012))
    elif n == 'forewood': walnut(M, gloss=.42, tone=(.050, .019, .012))
    elif n == 'grip':
        a, b = (M.z - 22.6) , (M.y + 20); c, d = (M.z - 52.4), (M.y + 76); far = ((a.abs() * .8 + b.abs() * .55).min(c.abs() * .8 + d.abs() * .55)); inside = far.step(7.2, 7.5) * (M.open(1).step(.2, .4)) * M.nx.abs().step(.55, .8); walnut(M, inside * (diamonds(M, 1.85, .62) * .8 - .45) - far.step(6.0, 6.3) * far.step(7.3, 7.0) * .3, inside, .40, BROWN, .84)
    elif n == 'rubber': plain(M, (.018, .018, .019), .74, 0, ((M.y / 5.2).tri().step(.55, .75)) * M.nx.abs().step(.6, .8) * M.z.step(343, 344) * M.z.step(355, 354) * -1.4, .09)
    elif n == 'spacer': plain(M, (.018, .018, .019), .6)
    elif n == 'red': plain(M, (.55, .02, .015), .4)
    elif n == 'dot': plain(M, (.85, .87, .82), .5)
    elif n == 'dark': plain(M, (.004, .004, .004), .9)

# ---------- bake ----------
def bake(what, size, samples, colour=False):
    im = bpy.data.images.new(what, size, size, alpha=False, float_buffer=False); im.colorspace_settings.name = 'sRGB' if colour else 'Non-Color'
    for M in Mats:
        t = M.t; [t.nodes.remove(n) for n in list(t.nodes) if n.get('end')]; add = lambda k: (n := t.nodes.new(k), n.__setitem__('end', 1))[0]; out = add('ShaderNodeOutputMaterial')
        if what == 'normal':
            b = add('ShaderNodeBevel'); b.samples = 8; b.inputs['Radius'].default_value = M.round; u = add('ShaderNodeBump'); u.inputs['Strength'].default_value = 1; u.inputs['Distance'].default_value = 1; t.links.new(M.height.k, u.inputs['Height']); t.links.new(b.outputs[0], u.inputs['Normal']); s = add('ShaderNodeBsdfDiffuse'); t.links.new(u.outputs[0], s.inputs['Normal'])
        else:
            s = add('ShaderNodeEmission')
            if what == 'color': t.links.new(M.color, s.inputs[0])
            else: c = add('ShaderNodeCombineColor'); t.links.new(M.open(22).step(-.10, .95).k, c.inputs[0]); t.links.new(M.rough.k, c.inputs[1]); t.links.new(M.metal.k, c.inputs[2]); t.links.new(c.outputs[0], s.inputs[0])
        t.links.new(s.outputs[0], out.inputs[0]); i = add('ShaderNodeTexImage'); i.image = im; t.nodes.active = i
    bpy.ops.object.select_all(action='DESELECT'); L = list(pieces.values()); [o.select_set(True) for o in L]; bpy.context.view_layer.objects.active = L[0]; scene.cycles.samples = samples; scene.cycles.use_denoising = False; scene.render.bake.margin = 6
    for i, o in enumerate(L): # each piece by itself, so the fore-end does not darken what is under it
        for q in L: q.hide_render = q is not o
        bpy.ops.object.select_all(action='DESELECT'); o.select_set(True); bpy.context.view_layer.objects.active = o; scene.render.bake.use_clear = i == 0; bpy.ops.object.bake(type='NORMAL' if what == 'normal' else 'EMIT', use_clear=i == 0, margin=6)
    a = np.empty(size * size * 4, np.float32); im.pixels.foreach_get(a); a = (np.clip(a.reshape(size, size, 4)[::-1, :, :3], 0, 1) * 255 + .5).astype(np.uint8); Image.fromarray(a).save(os.path.join(OUT, f'{WHICH}_{what}.webp'), quality=90 if what != 'normal' else 93, method=6)
bake('color', SIZE, 12, True); bake('normal', SIZE, 24); bake('orm', SIZE // 2, 48)

# ---------- write the mesh ----------
layout, blob = {}, bytearray()
def put(k, a, t): 
    while len(blob) % 4: blob.append(0)
    layout[k] = {'o': len(blob), 'n': int(a.size), 't': t}; blob.extend(a.tobytes())
for name, o in pieces.items():
    m = o.modifiers.new('t', 'TRIANGULATE'); m.keep_custom_normals = True; apply(o, m); m = o.data; m.calc_tangents(uvmap=m.uv_layers.active.name); n = len(m.loops); vi = np.empty(n, np.int32); m.loops.foreach_get('vertex_index', vi); co = np.empty(len(m.vertices) * 3, np.float32); m.vertices.foreach_get('co', co); P = co.reshape(-1, 3)[vi] / 1000; N = np.empty(n * 3, np.float32); m.loops.foreach_get('normal', N); T = np.empty(n * 3, np.float32); m.loops.foreach_get('tangent', T); S = np.empty(n, np.float32); m.loops.foreach_get('bitangent_sign', S); uv = np.empty(n * 2, np.float32); m.uv_layers.active.data.foreach_get('uv', uv)
    N = np.round(N.reshape(-1, 3) * 127).astype(np.int8); T = np.round(np.c_[T.reshape(-1, 3), S] * 127).astype(np.int8); U = np.round(np.clip(uv.reshape(-1, 2), 0, 1) * 65535).astype(np.uint16); key = np.c_[np.round(P * 1e6).astype(np.int64), N, T, U]; _, first, inv = np.unique(key, axis=0, return_index=True, return_inverse=True); inv = inv.reshape(-1)
    put(name + '.position', P[first].astype(np.float32), 'Float32Array'); put(name + '.normal', np.c_[N[first], np.zeros(len(first), np.int8)], 'Int8Array'); put(name + '.tangent', T[first], 'Int8Array'); put(name + '.uv', U[first], 'Uint16Array'); put(name + '.index', inv.astype(np.uint16 if len(first) < 65536 else np.uint32), 'Uint16Array' if len(first) < 65536 else 'Uint32Array'); print(name, len(first), 'vertices', n // 3, 'triangles')
open(os.path.join(OUT, WHICH + '.bin'), 'wb').write(blob); json.dump(layout, open(os.path.join(OUT, WHICH + '.json'), 'w'), separators=(',', ':'))
if os.environ.get('SAVE'): bpy.ops.wm.save_as_mainfile(filepath=os.environ['SAVE'])
