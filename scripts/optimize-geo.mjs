// Reduces GeoJSON size: rounds coordinates to 5 decimals (~1 m) and removes
// vertices that deviate less than TOLERANCE degrees from the simplified line.
// Usage: node scripts/optimize-geo.mjs public/geo/rm/*.geojson
import { readFileSync, writeFileSync } from 'node:fs'

const DECIMALS = 5
const TOLERANCE = 0.00002 // ~2 m at the latitude of Santiago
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

function douglasPeucker(points, sqTol) {
  const keep = new Uint8Array(points.length)
  keep[0] = keep[points.length - 1] = 1
  const stack = [[0, points.length - 1]]
  while (stack.length) {
    const [first, last] = stack.pop()
    let maxDist = 0
    let index = -1
    for (let i = first + 1; i < last; i++) {
      const d = sqSegDist(points[i], points[first], points[last])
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
  return points.filter((_, i) => keep[i])
}

function simplifyRing(ring) {
  const deduped = []
  for (const p of ring.map(round)) {
    const prev = deduped[deduped.length - 1]
    if (!prev || prev[0] !== p[0] || prev[1] !== p[1]) deduped.push(p)
  }
  const simplified = douglasPeucker(deduped, TOLERANCE * TOLERANCE)
  // A valid closed ring needs at least 4 positions; fall back to the deduped ring.
  return simplified.length >= 4 ? simplified : deduped
}

function simplifyGeometry(geometry) {
  if (!geometry) return geometry
  switch (geometry.type) {
    case 'Polygon':
      return { ...geometry, coordinates: geometry.coordinates.map(simplifyRing) }
    case 'MultiPolygon':
      return { ...geometry, coordinates: geometry.coordinates.map((poly) => poly.map(simplifyRing)) }
    case 'LineString':
      return { ...geometry, coordinates: simplifyRing(geometry.coordinates) }
    case 'MultiLineString':
      return { ...geometry, coordinates: geometry.coordinates.map(simplifyRing) }
    default:
      return geometry
  }
}

for (const file of process.argv.slice(2)) {
  const before = readFileSync(file, 'utf8')
  const data = JSON.parse(before)
  data.features = data.features.map((f) => ({ ...f, geometry: simplifyGeometry(f.geometry) }))
  const after = JSON.stringify(data)
  writeFileSync(file, after)
  console.log(`${file}: ${(before.length / 1024).toFixed(0)} KB -> ${(after.length / 1024).toFixed(0)} KB`)
}
