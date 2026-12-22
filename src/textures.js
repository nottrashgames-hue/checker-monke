import * as THREE from 'three';
const rng = s => () => (s = Math.imul(s ^ s >>> 15, 1 | s), s ^= s + Math.imul(s ^ s >>> 7, 61 | s), ((s ^ s >>> 14) >>> 0) / 4294967296);
const finish = (c, aniso) => { const t = new THREE.CanvasTexture(c); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = aniso; return t; };

// Short brushed hairs, strokes run along V. Tileable.
export function furTexture() {
  const N = 512, c = document.createElement('canvas'); c.width = c.height = N;
  const g = c.getContext('2d'), r = rng(7);
  g.fillStyle = '#6c6c6c'; g.fillRect(0, 0, N, N); g.lineCap = 'round';
  for (let i = 0; i < 15000; i++) {
    const depth = i / 15000, x = r() * N, y = r() * N, L = 8 + r() * 20, a = (r() - .5) * .9;
    const v = Math.round(60 + depth * 110 + (r() - .5) * 90);
    g.strokeStyle = `rgba(${v},${v},${v},.55)`; g.lineWidth = .7 + r() * 1.5;
    for (const ox of [-N, 0, N]) for (const oy of [-N, 0, N]) {
      const X = x + ox, Y = y + oy; if (X < -40 || X > N + 40 || Y < -40 || Y > N + 40) continue;
      g.beginPath(); g.moveTo(X, Y); g.quadraticCurveTo(X + a * L * .3, Y + L * .5, X + a * L, Y + L); g.stroke();
    }
  }
  return finish(c, 4);
}
// Tileable fbm value noise, for clouds and blotches.
export function noiseTexture() {
  const N = 256, c = document.createElement('canvas'); c.width = c.height = N;
  const g = c.getContext('2d'), im = g.createImageData(N, N), r = rng(21), f = new Float32Array(N * N);
  let amp = .5;
  for (let p = 4; p <= 64; p *= 2, amp *= .5) {
    const L = Float32Array.from({ length: p * p }, r);
    for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
      const u = x / N * p, v = y / N * p, i = u | 0, j = v | 0; let a = u - i, b = v - j; a = a * a * (3 - 2 * a); b = b * b * (3 - 2 * b);
      const at = (i, j) => L[(i % p) + (j % p) * p];
      f[x + y * N] += amp * ((at(i, j) * (1 - a) + at(i + 1, j) * a) * (1 - b) + (at(i, j + 1) * (1 - a) + at(i + 1, j + 1) * a) * b);
    }
  }
  f.forEach((v, i) => { im.data[i * 4] = im.data[i * 4 + 1] = im.data[i * 4 + 2] = v * 255; im.data[i * 4 + 3] = 255; });
  g.putImageData(im, 0, 0); return finish(c, 1);
}
