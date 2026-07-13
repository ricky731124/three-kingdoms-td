// ── Cut-in processor (canonical) ────────────────────────────────────────────
// Turns hero cut-in art into a uniform, transparent 1400x800 PNG so every one
// displays at exactly 210x120 in-game (showUltCutin contains into that box).
//
// USAGE (Git Bash):
//   SCR=<this dir>
//   NODE_PATH=<proj>/node_modules node cutin.cjs <publicDir> <backupDir> <previewDir> \
//       green:cutin_taishici from:public \
//       flat:cutin_dianwei  from:backup \
//       green:cutin_zhugeliang from:backup dens:0.03
// Each arg after the 3 dirs = "<mode>:<name> [from:public|backup] [dens:<f>]".
//   mode  green = chroma-key the sampled background green (handles green eyes +
//                 bow-loop pockets, because it keys the SPECIFIC bg colour globally);
//         flat  = remove all pixels near the border colour (white/gray + enclosed blobs).
//   from  public = read current public file; backup = read the pristine raw backup.
//   dens  optional content-crop density (fraction of a row/col that must be opaque
//         to count) — raise it to trim faint effect tendrils so the figure fills more.
// Pristine sources are copied to <backup>/<name>_raw.png (once) so re-runs are stable.
// A magenta-composited preview <previewDir>/prev_<name>.png is written for eyeballing.
const fs = require('fs'); const path = require('path'); const { PNG } = require('pngjs')
const [PUB, BACKUP, PREV] = process.argv.slice(2, 5)
const toks = process.argv.slice(5)
const jobs = []
for (const t of toks) {
  if (t.startsWith('green:') || t.startsWith('flat:')) jobs.push({ mode: t.split(':')[0], name: t.split(':')[1], from: 'public', dens: 0 })
  else if (t.startsWith('from:')) jobs[jobs.length - 1].from = t.split(':')[1]
  else if (t.startsWith('dens:')) jobs[jobs.length - 1].dens = parseFloat(t.split(':')[1])
}
const TARGET_W = 1400, TARGET_H = 800, FILL = 0.94
const FTOL = 42, FSOFT = FTOL * 1.7, GTOL = 84, GSOFT = 46

const gdom = (r, g, b) => g - Math.max(r, b)
function bgGreen(png) {
  const { width: W, height: H, data } = png; let r = 0, g = 0, b = 0, n = 0
  const s = (x, y) => { const i = (y * W + x) * 4; if (gdom(data[i], data[i + 1], data[i + 2]) > 40) { r += data[i]; g += data[i + 1]; b += data[i + 2]; n++ } }
  for (let x = 0; x < W; x += 3) { s(x, 0); s(x, H - 1) }
  for (let y = 0; y < H; y += 3) { s(0, y); s(W - 1, y) }
  return n ? [r / n, g / n, b / n] : [0, 255, 0]
}
function keyGreen(png) {
  const c = bgGreen(png); const { data } = png
  for (let i = 0; i < data.length; i += 4) {
    const r = data[i], g = data[i + 1], b = data[i + 2]
    const d = Math.max(Math.abs(r - c[0]), Math.abs(g - c[1]), Math.abs(b - c[2]))
    if (d <= GTOL) { data[i + 3] = 0; continue }
    if (d <= GTOL + GSOFT) data[i + 3] = Math.min(data[i + 3], Math.round(255 * (d - GTOL) / GSOFT))
    const cap = Math.max(r, b); if (g > cap) data[i + 1] = Math.round(cap + (g - cap) * 0.4)   // spill suppress
  }
}
function palette(png) {
  const { width: W, height: H, data } = png; const pal = []
  const add = (r, g, b) => { for (const c of pal) if (Math.abs(r - c[0]) <= 18 && Math.abs(g - c[1]) <= 18 && Math.abs(b - c[2]) <= 18) return; pal.push([r, g, b]) }
  const s = (x, y) => { const i = (y * W + x) * 4; add(data[i], data[i + 1], data[i + 2]) }
  for (let x = 0; x < W; x += 3) { s(x, 0); s(x, H - 1) }
  for (let y = 0; y < H; y += 3) { s(0, y); s(W - 1, y) }
  return pal
}
const nd = (pal, r, g, b) => { let d0 = Infinity; for (const c of pal) { const d = Math.max(Math.abs(r - c[0]), Math.abs(g - c[1]), Math.abs(b - c[2])); if (d < d0) d0 = d } return d0 }
function keyFlat(png) {
  const { width: W, height: H, data } = png; const pal = palette(png); const N = W * H; const bg = new Uint8Array(N)
  for (let i = 0; i < N; i++) { if (nd(pal, data[i * 4], data[i * 4 + 1], data[i * 4 + 2]) <= FTOL) { bg[i] = 1; data[i * 4 + 3] = 0 } }
  for (let i = 0; i < N; i++) {
    if (bg[i]) continue; const x = i % W, y = (i / W) | 0
    const edge = (x > 0 && bg[i - 1]) || (x < W - 1 && bg[i + 1]) || (y > 0 && bg[i - W]) || (y < H - 1 && bg[i + W])
    if (edge) { const d = nd(pal, data[i * 4], data[i * 4 + 1], data[i * 4 + 2]); if (d < FSOFT) data[i * 4 + 3] = Math.round(255 * (d / FSOFT)) }
  }
}
function bbox(png, dens) {
  const { width: W, height: H, data } = png
  const rowN = new Array(H).fill(0), colN = new Array(W).fill(0)
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) if (data[(y * W + x) * 4 + 3] > 40) { rowN[y]++; colN[x]++ }
  const rt = Math.max(1, Math.floor(W * dens)), ct = Math.max(1, Math.floor(H * dens))
  let minX = 0, maxX = W - 1, minY = 0, maxY = H - 1
  while (minY < H && rowN[minY] < rt) minY++; while (maxY > minY && rowN[maxY] < rt) maxY--
  while (minX < W && colN[minX] < ct) minX++; while (maxX > minX && colN[maxX] < ct) maxX--
  return { minX, minY, w: maxX - minX + 1, h: maxY - minY + 1 }
}
function resample(src, W, sx0, sy0, sw, sh, dw, dh) {
  const out = new Uint8Array(dw * dh * 4)
  for (let y = 0; y < dh; y++) for (let x = 0; x < dw; x++) {
    const fx = sx0 + (x + 0.5) * sw / dw - 0.5, fy = sy0 + (y + 0.5) * sh / dh - 0.5
    const x0 = Math.floor(fx), y0 = Math.floor(fy), tx = fx - x0, ty = fy - y0
    const px = (xx, yy) => { xx = Math.max(0, Math.min(W - 1, xx)); yy = Math.max(0, yy); return (yy * W + xx) * 4 }
    const a = px(x0, y0), b = px(x0 + 1, y0), c = px(x0, y0 + 1), e = px(x0 + 1, y0 + 1), d = (y * dw + x) * 4
    for (let k = 0; k < 4; k++) { const t = src[a + k] * (1 - tx) + src[b + k] * tx, u = src[c + k] * (1 - tx) + src[e + k] * tx; out[d + k] = Math.round(t * (1 - ty) + u * ty) }
  }
  return out
}
const magenta = (data, W, H) => { const o = new PNG({ width: W, height: H }); for (let i = 0; i < W * H; i++) { const a = data[i * 4 + 3] / 255; o.data[i * 4] = Math.round(data[i * 4] * a + 255 * (1 - a)); o.data[i * 4 + 1] = Math.round(data[i * 4 + 1] * a); o.data[i * 4 + 2] = Math.round(data[i * 4 + 2] * a + 255 * (1 - a)); o.data[i * 4 + 3] = 255 } return o }

for (const job of jobs) {
  const pub = path.join(PUB, job.name + '.png'), bak = path.join(BACKUP, job.name + '_raw.png')
  if (job.from === 'public') fs.copyFileSync(pub, bak)                 // refresh pristine backup from new source
  const png = PNG.sync.read(fs.readFileSync(job.from === 'backup' ? bak : pub))
  if (job.mode === 'green') keyGreen(png); else keyFlat(png)
  const bb = bbox(png, job.dens || 0.008)
  const scale = Math.min((TARGET_W * FILL) / bb.w, (TARGET_H * FILL) / bb.h)
  const dw = Math.max(1, Math.round(bb.w * scale)), dh = Math.max(1, Math.round(bb.h * scale))
  const sc = resample(png.data, png.width, bb.minX, bb.minY, bb.w, bb.h, dw, dh)
  const out = new PNG({ width: TARGET_W, height: TARGET_H })
  const ox = ((TARGET_W - dw) / 2) | 0, oy = ((TARGET_H - dh) / 2) | 0
  for (let y = 0; y < dh; y++) for (let x = 0; x < dw; x++) { const s = (y * dw + x) * 4, d = ((y + oy) * TARGET_W + (x + ox)) * 4; out.data[d] = sc[s]; out.data[d + 1] = sc[s + 1]; out.data[d + 2] = sc[s + 2]; out.data[d + 3] = sc[s + 3] }
  fs.writeFileSync(pub, PNG.sync.write(out))
  fs.writeFileSync(path.join(PREV, 'prev_' + job.name + '.png'), PNG.sync.write(magenta(out.data, TARGET_W, TARGET_H)))
  console.log(`${job.name}: ${job.mode} from ${job.from} dens ${job.dens || 0.008} content ${bb.w}x${bb.h} -> ${dw}x${dh}`)
}
console.log('done')
