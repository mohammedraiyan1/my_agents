// Downloads real elevation for each place into assets/dem/, from the public AWS Terrain Tiles
// (Terrarium PNGs, built from SRTM and others). Only needed when adding or moving a place.
import fs from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
const OUT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'assets', 'dem')
await fs.mkdir(OUT, { recursive: true })
const Z = 13
const ALL = { empty: [21.0, 52.5], liwa: [23.10, 53.95], khor: [24.58, 51.38], wadi: [25.10, 56.06], rum: [29.56151, 35.4213] }
// node scripts/fetch-dem.mjs rum  fetches only the places named, and keeps the rest of dem.json
const want = process.argv.slice(2), PLACES = want.length ? Object.fromEntries(want.map((k) => { if (!ALL[k]) throw new Error('no place ' + k); return [k, ALL[k]] })) : ALL
const tile = (lat, lon) => { const n = 2 ** Z, r = lat * Math.PI / 180
  return [((lon + 180) / 360) * n, ((1 - Math.log(Math.tan(r) + 1 / Math.cos(r)) / Math.PI) / 2) * n] }
let meta = {}
if (want.length) try { meta = JSON.parse(await fs.readFile(path.join(OUT, 'dem.json'), 'utf8')) } catch {}
for (const [k, [lat, lon]] of Object.entries(PLACES)) {
  const [fx, fy] = tile(lat, lon), tx = Math.floor(fx), ty = Math.floor(fy)
  meta[k] = { lat, lon, z: Z, x0: tx - 1, y0: ty - 1, cx: (fx - tx + 1) * 256, cy: (fy - ty + 1) * 256, px: 40075016.686 * Math.cos(lat * Math.PI / 180) / 2 ** Z / 256 }
  for (let j = -1; j <= 1; j++) for (let i = -1; i <= 1; i++) {
    const url = `https://s3.amazonaws.com/elevation-tiles-prod/terrarium/${Z}/${tx + i}/${ty + j}.png`
    const r = await fetch(url); if (!r.ok) throw new Error(url + ' ' + r.status)
    await fs.writeFile(path.join(OUT, `dem-${k}-${i + 1}${j + 1}.png`), Buffer.from(await r.arrayBuffer()))
  }
}
await fs.writeFile(path.join(OUT, 'dem.json'), JSON.stringify(meta, null, 1))
console.log(JSON.stringify(meta))
