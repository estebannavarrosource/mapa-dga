// Recorta la capa nacional de canales de riego (DGA) a la Región Metropolitana y la aligera para la web.
// Uso: node scripts/build-canales.mjs <canales_riego.geojson> [salida]
// Se conserva todo canal con al menos un vértice dentro del límite regional, sin cortar su trazado.
import { readFileSync, writeFileSync } from 'node:fs'

const [src, out = 'public/geo/rm/canales-riego.geojson'] = process.argv.slice(2)
if (!src) {
  console.error('Uso: node scripts/build-canales.mjs <canales_riego.geojson> [salida]')
  process.exit(1)
}

const DECIMALS = 5
const TOLERANCE = 0.00002 // ~2 m, igual que optimize-geo.mjs
const factor = 10 ** DECIMALS
const round = ([x, y]) => [Math.round(x * factor) / factor, Math.round(y * factor) / factor]

function sqSegDist(p, a, b) {
  let [x, y] = a
  let dx = b[0] - x
  let dy = b[1] - y
  if (dx !== 0 || dy !== 0) {
    const t = ((p[0] - x) * dx + (p[1] - y) * dy) / (dx * dx + dy * dy)
    if (t > 1) [x, y] = b
    else if (t > 0) {
      x += dx * t
      y += dy * t
    }
  }
  dx = p[0] - x
  dy = p[1] - y
  return dx * dx + dy * dy
}

function simplifyLine(line) {
  const pts = []
  for (const p of line.map(round)) {
    const prev = pts[pts.length - 1]
    if (!prev || prev[0] !== p[0] || prev[1] !== p[1]) pts.push(p)
  }
  if (pts.length < 3) return pts
  const keep = new Uint8Array(pts.length)
  keep[0] = keep[pts.length - 1] = 1
  const stack = [[0, pts.length - 1]]
  const sqTol = TOLERANCE * TOLERANCE
  while (stack.length) {
    const [first, last] = stack.pop()
    let maxDist = 0
    let index = -1
    for (let i = first + 1; i < last; i++) {
      const d = sqSegDist(pts[i], pts[first], pts[last])
      if (d > maxDist) {
        maxDist = d
        index = i
      }
    }
    if (index !== -1 && maxDist > sqTol) {
      keep[index] = 1
      stack.push([first, index], [index, last])
    }
  }
  return pts.filter((_, i) => keep[i])
}

function inRing([x, y], ring) {
  let inside = false
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, yi] = ring[i]
    const [xj, yj] = ring[j]
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside
  }
  return inside
}

const limit = JSON.parse(readFileSync('public/geo/rm/limite-rm.geojson', 'utf8'))
const polys = limit.features.flatMap((f) => (f.geometry.type === 'Polygon' ? [f.geometry.coordinates] : f.geometry.coordinates))
let box = [Infinity, Infinity, -Infinity, -Infinity]
for (const poly of polys)
  for (const [x, y] of poly[0]) box = [Math.min(box[0], x), Math.min(box[1], y), Math.max(box[2], x), Math.max(box[3], y)]

const inRegion = (pt) =>
  pt[0] >= box[0] &&
  pt[0] <= box[2] &&
  pt[1] >= box[1] &&
  pt[1] <= box[3] &&
  polys.some((poly) => inRing(pt, poly[0]) && !poly.slice(1).some((hole) => inRing(pt, hole)))

const data = JSON.parse(readFileSync(src, 'utf8'))
const lines = (g) => (g.type === 'LineString' ? [g.coordinates] : g.type === 'MultiLineString' ? g.coordinates : [])

const features = []
for (const f of data.features) {
  if (!f.geometry || !lines(f.geometry).some((l) => l.some(inRegion))) continue
  const parts = lines(f.geometry).map(simplifyLine).filter((l) => l.length >= 2)
  if (!parts.length) continue
  const p = f.properties
  features.push({
    type: 'Feature',
    properties: {
      cod: p.codcan,
      nombre: p.nom_can?.trim() || null,
      tipo: p.tipo_can_g ?? null,
      fuente: [p.tipo_fuen, p.nom_fuen].filter(Boolean).join(' · ') || null,
      long_m: p.long_sig == null ? null : Math.round(p.long_sig),
    },
    geometry: parts.length === 1 ? { type: 'LineString', coordinates: parts[0] } : { type: 'MultiLineString', coordinates: parts },
  })
}

writeFileSync(out, JSON.stringify({ type: 'FeatureCollection', features }))
console.log(`${out}: ${features.length} de ${data.features.length} canales, ${(JSON.stringify({ features }).length / 1024).toFixed(0)} KB`)
