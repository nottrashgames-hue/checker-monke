"""Cuts the game's sounds out of recorded CC0 packs (see THIRD_PARTY.md) into one file: assets/sounds.mp3 + sounds.json.
Usage: python3 tools/sounds.py <folder with the unpacked packs>   (needs numpy and ffmpeg)"""
import sys, glob, json, subprocess, numpy as np
R, SR = sys.argv[1], 44100
def load(name):
    f = [f for f in sorted(glob.glob(f'{R}/**/{name}', recursive=True)) if '__MACOSX' not in f]
    assert f, name
    return np.frombuffer(subprocess.run(['ffmpeg', '-v', 'error', '-i', f[0], '-ac', '1', '-ar', str(SR), '-f', 'f32le', '-'], capture_output=True, check=True).stdout, np.float32).astype(float)
def band(x, lo, hi):
    n = len(x) + 8192; F = np.fft.rfft(x, n); f = np.fft.rfftfreq(n, 1 / SR) + 1e-9
    return np.fft.irfft(F / np.sqrt(1 + (lo / f) ** 4) / np.sqrt(1 + (f / hi) ** 4), n)[:len(x)]
def env(x, w=441):
    n = len(x) // w; return np.sqrt((x[:n * w].reshape(n, w) ** 2).mean(1) + 1e-14)
def trim(x, longest):
    e = env(x); on = np.nonzero(e > e.max() * .04)[0]; a = max(0, on[0] - 1) * 441; b = min(len(x), (on[-1] + 2) * 441, a + int(longest * SR)); x = x[a:b].copy()
    k = min(88, len(x)); x[:k] *= np.linspace(0, 1, k); k = min(int(.09 * SR), len(x) // 2); x[-k:] *= np.cos(np.linspace(0, np.pi / 2, k)) ** 2; return x
def level(x):  # equal loudness over the loudest 120 ms, never clipping
    e = env(x); k = min(12, len(e)); rms = np.sqrt(np.convolve(e ** 2, np.ones(k) / k, 'valid').max()); x = x * (.20 / rms); return np.tanh(x * 1.1) / 1.1 * .95
def one(name, longest=.7, lo=60, hi=16000, speed=1.):
    x = load(name)
    if speed != 1: x = np.interp(np.arange(0, len(x) - 1, speed), np.arange(len(x)), x)
    return level(trim(band(x, lo, hi), longest))
def hush(x, N=1024):  # takes the steady background hiss out of a recording
    H = N // 4; w = np.hanning(N + 1)[:N]; n = (len(x) - N) // H; X = np.array([np.fft.rfft(x[i * H:i * H + N] * w) for i in range(n)]); M = np.abs(X); floor = np.median(M, 0) * 2.2
    G = np.clip(1 - floor / (M + 1e-12), .03, 1); G = (G + np.roll(G, 1, 0) + np.roll(G, -1, 0) + np.roll(G, 1, 1) + np.roll(G, -1, 1)) / 5; y = np.zeros(len(x))
    for i in range(n): y[i * H:i * H + N] += np.fft.irfft(X[i] * G[i], N) * w / 1.5
    return y
def rips():  # the separate pulls in one long recording of meat being torn, with the room rumble taken out
    x = hush(band(load('rippingintomeat_0.mp3'), 170, 14000)); e = env(x); e = np.convolve(e, np.ones(5) / 5, 'same'); out, used = [], np.zeros(len(e), bool)
    for i in np.argsort(-e):
        if used[max(0, i - 25):i + 50].any(): continue
        a = i
        while a > 0 and i - a < 22 and e[a - 1] > e[i] * .10: a -= 1
        used[a:i + 50] = True; out.append((i, level(trim(x[a * 441:(i + 48) * 441], .55))))
        if len(out) == 12: break
    return [r for _, r in out]
def layer(*xs):
    y = np.zeros(max(len(x) + int(at * SR) for x, g, at in xs))
    for x, g, at in xs: k = int(at * SR); y[k:k + len(x)] += x * g
    return level(y)
meat = rips()
S = {
  'rip': meat[:8],
  'tear': [layer((one(f'Wet Break {n}.wav', .6, 200), .8, 0), (meat[i], .9, .02)) for i, n in enumerate((1, 4, 7, 8))],
  'bone': [layer((one(f'Deep Break {n}.wav', .6, 45), 1, 0), (one(f'impactcrunch0{k}.mp3.flac', .5, 120), .55, .03)) for n, k in ((1, 1), (4, 2), (5, 3), (7, 4), (10, 5))],
  'spine': [one(f'Wet Break {n}.wav', .32, 150) for n in (9, 10, 5, 3)] + [one(f'Deep Break {n}.wav', .3, 90, speed=1.25) for n in (2, 9)],
  'squelch': [one(f'impactsplat0{n}.mp3.flac', .5, 90) for n in (3, 4, 7, 8)] + meat[8:12],
  'splat': [one(f'impactsplat0{n}.mp3.flac', 1., 60) for n in (1, 2, 5, 6)],
  'spurt': [one(f'sfx100v2_footstep_wet_0{n}.ogg', .35, 150, 9000) for n in (1, 2, 3)] + [one('splash_02.ogg', .4, 200, 8000)],
  'plop': [one(f'squish_0{n}.mp3', .35, 120) for n in ('1_0', '2', '3', '6')],
  'body': [one('hit_04.ogg', .4, 40, 3500), one('sfx100v2_hit_02.ogg', .4, 40, 3500), one('sfx100v2_hit_01.ogg', .4, 40, 3500), one('bfh1_hit_07.ogg', .4, 40, 3500)],
  'grass': [one(f'Fantozzi-Sand{n}.flac', .4, 90, 9000) for n in ('L1', 'L2', 'L3', 'R1', 'R2', 'R3')],
  'pat': [one(f'{n}.ogg', .16, 45, 650) for n in ('sfx100v2_hit_01', 'sfx100v2_hit_02', 'hit_04', 'wood_hit_09')],
  'board': [one(f'sfx100v2_footstep_wood_0{n}.ogg', .3) for n in (1, 2, 3, 4)],
  'crate': [one(f'wood_{n}.ogg', .4) for n in ('hit_05', 'hit_07', 'hit_08', 'slam_04', 'hammer_01')],
  'stick': [one(f'wood_{n}.ogg', .35) for n in ('hit_03', 'hit_04', 'slam_02', 'falling_04')],
  'barrel': [layer((one(f'wood_hit_0{n}.ogg', .4), 1, 0), (one(f'bfh1_metal_hit_0{k}.ogg', .4), .3, .01)) for n, k in ((8, 5), (9, 2), (5, 4))],
  'metal': [one(f'metal_hit_0{n}.ogg', .35) for n in (1, 3)] + [one(f'bfh1_metal_hit_0{n}.ogg', .35) for n in (4, 6)],
  'smash': [one(f'{n}.mp3.flac', 1.3) for n in ('crack08', 'impactwood07', 'impactwood11', 'impactwood23')],
  'hoops': [one('bfh1_metal_falling_01.ogg', 1.), one('bfh1_metal_falling_02.ogg', .8)],
  'grab': [one(f'swish-{n}.wav', .25, 80, 9000) for n in (1, 4, 9)],
  'key': [one(f'sfx100v2_switch_0{n}.ogg', .2) for n in (1, 2)] + [one('switch_02.ogg', .2)],
  'toggle': [one('toggle_001.ogg', .2)], 'done': [one('confirmation_001.ogg', .5)],
  'spawn': [layer((one('sfx100v2_air_03.ogg', .3), .5, 0), (one(f'maximize_00{n}.ogg', .4), .8, .02), (one(f'plop_0{k}.ogg', .3), 1, .12)) for n, k in ((8, 1), (6, 2))],
  'clear': [layer((one('sfx100v2_air_02.ogg', .7), .8, 0), (one('minimize_008.ogg', .4), .7, .02))],
}
for k in ('grass', 'pat', 'board', 'crate', 'stick', 'barrel', 'metal', 'body', 'key', 'bone', 'splat', 'plop', 'spine'):  # a hit has to be heard the moment it lands
    for i, x in enumerate(S[k]):
        a = max(0, np.argmax(np.abs(x) > np.abs(x).max() * .22) - int(.006 * SR)); x = x[a:].copy(); x[:88] *= np.linspace(0, 1, 88); S[k][i] = x
GAP = np.zeros(int(.08 * SR)); parts, at, table = [GAP], len(GAP), {}
for k, xs in S.items():
    table[k] = []
    for x in xs: table[k].append([round(at / SR, 4), round(len(x) / SR, 4)]); parts += [x, GAP]; at += len(x) + len(GAP)
raw = np.concatenate(parts).astype(np.float32); assert np.abs(raw).max() < 1 and np.isfinite(raw).all()
subprocess.run(['ffmpeg', '-v', 'error', '-y', '-f', 'f32le', '-ar', str(SR), '-ac', '1', '-i', '-', '-c:a', 'libmp3lame', '-q:a', '3', '-map_metadata', '-1', 'assets/sounds.mp3'], input=raw.tobytes(), check=True)
json.dump(table, open('assets/sounds.json', 'w'), separators=(',', ':')); print(f'{sum(map(len, S.values()))} sounds, {at / SR:.1f}s')
