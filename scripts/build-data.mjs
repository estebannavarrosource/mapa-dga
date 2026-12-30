// Convierte el Excel consolidado en archivos JSON livianos para el visor.
//   public/data/meta.json        -> catálogo (estaciones, parámetros, organismos)
//   public/data/stations.geojson -> puntos geográficos (solo estaciones con coordenadas válidas)
//   public/data/summary.json     -> presencia de parámetros por estación (para filtros)
//   public/data/h/<id>.json      -> historial de una estación (se carga bajo demanda)
//
// No se inventan ni corrigen datos: las coordenadas inválidas se descartan y
// las unidades, valores y comparadores originales se conservan. Solo se
// descartan filas imposibles: sin fecha, o con fecha posterior a hoy.
import { readFileSync, readdirSync, mkdirSync, writeFileSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { read, utils } from 'xlsx'
import proj4 from 'proj4'

const ROOT = process.cwd()
const DATA_DIR = join(ROOT, 'data')
const OUT = join(ROOT, 'public', 'data')

const file = readdirSync(DATA_DIR).find((f) => f.toLowerCase().endsWith('.xlsx'))
if (!file) throw new Error('No se encontró un .xlsx en /data')
console.log('Leyendo', file)

const wb = read(readFileSync(join(DATA_DIR, file)))
const puntosRaw = utils.sheet_to_json(wb.Sheets['PuntosMonitoreo'], { defval: null }).filter((r) => r.PuntoMonitoreo)
const datosRaw = utils.sheet_to_json(wb.Sheets['DatosMonitoreo'], { defval: null })
const limites = utils.sheet_to_json(wb.Sheets['Limites'], { defval: null })
const limitesNumericos = limites.filter((r) => r.LimiteInferior != null || r.LimiteSuperior != null).length
console.log(`Puntos: ${puntosRaw.length} · Datos: ${datosRaw.length} · Límites numéricos: ${limitesNumericos}`)

// ---------- utilidades ----------
const norm = (s) =>
  String(s ?? '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase()

const clean = (s) => String(s ?? '').replace(/\s+/g, ' ').trim()

const KEEP_UPPER = new Set(['APR', 'CA', 'RM', 'II', 'III', 'IV', 'BNUP', 'DGA', 'SISS', 'EN', 'AJ', 'A.J.'])
const SMALL = new Set(['en', 'de', 'del', 'la', 'el', 'los', 'las', 'y', 'antes', 'a', 'al', 'con', 'sobre'])
function prettyName(name) {
  const n = clean(name)
  if (n !== n.toUpperCase() || !/[A-ZÁÉÍÓÚÑ]/.test(n)) return n
  return n
    .toLowerCase()
    .split(' ')
    .map((w, i) => {
      const up = w.toUpperCase().replace(/[()]/g, '')
      if (KEEP_UPPER.has(up) && up !== 'EN') return w.toUpperCase()
      if (i > 0 && SMALL.has(w)) return w
      return w.charAt(0).toUpperCase() + w.slice(1)
    })
    .join(' ')
}

const UNIT_FIX = { 'Unidad de pH': 'unidad pH', 'mg CaCO3/L': 'mg/L CaCO3' }
const normUnit = (u) => {
  const t = clean(u)
  if (!t || t === '-') return ''
  return UNIT_FIX[t] ?? t
}

const BODY_LABEL = {
  'Río o quebrada': 'Río o quebrada',
  Acuífero: 'Acuífero',
  'Lago o laguna': 'Lago o laguna',
  'Infraestructura (cámara de monitoreo, drenes, piscinas, otros)': 'Infraestructura',
  Otro: 'Otro',
}
const ORIGIN_LABEL = {
  DGA: 'Dirección General de Aguas (DGA)',
  AngloAmerican: 'Anglo American',
  'Aguas Andinas': 'Aguas Andinas',
  SISS: 'Superintendencia de Servicios Sanitarios (SISS)',
  'Lo Barnechea': 'Lo Barnechea',
}

const GROUPS = [
  ['Básicos del agua', /^(potencial de hidr|conductividad|temperatura|ox[ií]geno disuelto|saturaci[oó]n de ox|turbiedad|s[oó]lidos|potencial redox|alcalinidad|raz[oó]n de adsorci|dureza|acidez|transparencia|color|olor)/i],
  ['Materia orgánica y nutrientes', /^(demanda|clorofila|nitr[oó]geno|nitrato|nitrito|amonio|amoniaco|f[oó]sforo|fosfato|cianuro)/i],
  ['Sales e iones', /^(cloruro|sulfato|bicarbonato|carbonato|fluoruro|s[ií]lice|calcio|magnesio|sodio|potasio)/i],
  ['Metales y metaloides', /(total|disuelt[oa]|hexavalente)$/i],
]
const groupOf = (name) => GROUPS.find(([, re]) => re.test(name))?.[0] ?? 'Otros parámetros'

// ---------- coordenadas ----------
const projCache = {}
function toLonLat(e, n, huso) {
  const zone = Number(huso) || 19
  const def = (projCache[zone] ??= `+proj=utm +zone=${zone} +south +datum=WGS84 +units=m +no_defs`)
  const [lon, lat] = proj4(def, 'WGS84', [e, n])
  return [Number(lon.toFixed(5)), Number(lat.toFixed(5))]
}
const inArea = (lon, lat) => lat > -34.8 && lat < -32 && lon > -72.2 && lon < -69.5

// ---------- estaciones ----------
const stations = new Map() // clave -> estación
const keyOf = (origen, punto) => `${clean(origen)}|${norm(punto)}`

function ensureStation(origen, punto) {
  const key = keyOf(origen, punto)
  let s = stations.get(key)
  if (!s) {
    s = { key, origin: clean(origen), names: new Map(), coords: new Map(), bodies: new Map(), params: new Map() }
    stations.set(key, s)
  }
  const nm = clean(punto)
  s.names.set(nm, (s.names.get(nm) ?? 0) + 1)
  return s
}

let invalidCoords = 0
const outOfArea = []
for (const p of puntosRaw) {
  const s = ensureStation(p.Origen, p.PuntoMonitoreo)
  if (p.CuerpoDeAgua) s.bodies.set(p.CuerpoDeAgua, (s.bodies.get(p.CuerpoDeAgua) ?? 0) + 1)
  const e = p.CoordenadaUTMEste
  const n = p.CoordenadaUTMNorte
  if (typeof e !== 'number' || typeof n !== 'number' || !(e > 100000 && e < 900000 && n > 5000000 && n < 7000000)) {
    invalidCoords++
    continue
  }
  const [lon, lat] = toLonLat(e, n, p.Huso)
  if (!inArea(lon, lat)) {
    outOfArea.push([p.PuntoMonitoreo, lon, lat])
    continue
  }
  const ck = `${lon},${lat}`
  s.coords.set(ck, (s.coords.get(ck) ?? 0) + 1)
}

// ---------- mediciones ----------
const paramKeyMap = new Map() // clave -> parámetro
const nameUnits = new Map()
function ensureParam(nombre, unidad) {
  const name = clean(nombre)
  const unit = normUnit(unidad)
  const key = `${norm(name)}||${unit}`
  let p = paramKeyMap.get(key)
  if (!p) {
    p = { key, name, unit, rows: 0, stations: new Set(), numeric: 0 }
    paramKeyMap.set(key, p)
    const set = nameUnits.get(norm(name)) ?? new Set()
    set.add(unit)
    nameUnits.set(norm(name), set)
  }
  return p
}

function parseValor(valor, tipo) {
  const t = tipo ? String(tipo).trim().toLowerCase() : ''
  const base = t === 'menor a' ? 1 : t === 'mayor a' ? 2 : 0
  if (typeof valor === 'number') return { v: valor, c: base, x: null }
  const s = clean(valor)
  if (!s) return { v: null, c: 0, x: null }
  const m = s.match(/^([<>])\s*(-?\d+(?:[.,]\d+)?)$/)
  if (m) return { v: Number(m[2].replace(',', '.')), c: m[1] === '<' ? 1 : 2, x: null }
  if (/^-?\d+(,\d+)?$/.test(s)) return { v: Number(s.replace(',', '.')), c: base, x: null }
  if (/^-?\d+(\.\d+)?$/.test(s)) return { v: Number(s), c: base, x: null }
  return { v: null, c: 0, x: s }
}

// Una medición no puede ser posterior al día en que se genera el visor: esas
// filas se descartan (y se informan al final) para no mostrar fechas futuras.
const buildDay = Math.floor(Date.now() / 86400000)
const futureRows = []

for (const r of datosRaw) {
  if (r.Fecha == null || !r.Parametro) continue
  if (Math.floor(Number(r.Fecha) - 25569) > buildDay) {
    futureRows.push([r.PuntoMonitoreo, r.Parametro, Number(r.Fecha) - 25569])
    continue
  }
  const s = ensureStation(r.Origen, r.PuntoMonitoreo)
  const p = ensureParam(r.Parametro, r.UnidadMedida)
  const { v, c, x } = parseValor(r.Valor, r.ValorTipo)
  if (v == null && x == null) continue
  const t = Number((Number(r.Fecha) - 25569).toFixed(4))
  let list = s.params.get(p.key)
  if (!list) s.params.set(p.key, (list = []))
  list.push(x != null ? [t, null, 0, x] : [t, v, c])
  p.rows++
  p.stations.add(s.key)
  if (v != null) p.numeric++
}

// ---------- catálogo de parámetros ----------
const params = [...paramKeyMap.values()].sort((a, b) => b.rows - a.rows)
params.forEach((p, i) => {
  p.idx = i
  const multi = (nameUnits.get(norm(p.name))?.size ?? 1) > 1
  p.label = multi && p.unit ? `${p.name} (${p.unit})` : p.name
})
const paramIndexByKey = new Map(params.map((p) => [p.key, p.idx]))

// ---------- salida ----------
rmSync(join(OUT, 'h'), { recursive: true, force: true })
mkdirSync(join(OUT, 'h'), { recursive: true })

const withData = [...stations.values()].filter((s) => s.params.size > 0)
const mode = (map) => [...map.entries()].sort((a, b) => b[1] - a[1])[0]?.[0]

const entries = withData
  .map((s) => {
    const names = [...s.names.keys()]
    const preferred = names.find((n) => n !== n.toUpperCase()) ?? names[0]
    return { s, name: prettyName(preferred) }
  })
  .sort((a, b) => a.name.localeCompare(b.name, 'es'))

const metaStations = []
const features = []
const summary = {}
let globalMin = Infinity
let globalMax = -Infinity
let totalRows = 0
const bounds = [Infinity, Infinity, -Infinity, -Infinity]
const day = (t) => Math.floor(t)

entries.forEach(({ s, name }, i) => {
  const id = String(i + 1)
  const body = BODY_LABEL[mode(s.bodies)] ?? 'Sin clasificar'
  const coordKey = mode(s.coords)
  const loc = coordKey ? coordKey.split(',').map(Number) : null
  const multi = s.coords.size > 1

  const plist = []
  const sum = []
  let first = Infinity
  let last = -Infinity
  let rows = 0
  for (const [pk, list] of s.params) {
    list.sort((a, b) => a[0] - b[0])
    const pi = paramIndexByKey.get(pk)
    plist.push({ k: pi, r: list })
    const f = day(list[0][0])
    const l = day(list[list.length - 1][0])
    sum.push([pi, list.length, f, l])
    first = Math.min(first, f)
    last = Math.max(last, l)
    rows += list.length
  }
  plist.sort((a, b) => b.r.length - a.r.length)
  totalRows += rows
  globalMin = Math.min(globalMin, first)
  globalMax = Math.max(globalMax, last)

  writeFileSync(join(OUT, 'h', `${id}.json`), JSON.stringify({ id, p: plist }))
  summary[id] = sum

  metaStations.push({
    id,
    n: name,
    o: s.origin,
    b: body,
    loc: Boolean(loc),
    ...(loc ? { x: loc[0], y: loc[1] } : {}),
    ...(multi ? { m: s.coords.size } : {}),
    r: rows,
    f: first,
    l: last,
  })

  if (loc) {
    features.push({
      type: 'Feature',
      geometry: { type: 'Point', coordinates: loc },
      properties: { id, n: name, o: s.origin, b: body },
    })
    bounds[0] = Math.min(bounds[0], loc[0])
    bounds[1] = Math.min(bounds[1], loc[1])
    bounds[2] = Math.max(bounds[2], loc[0])
    bounds[3] = Math.max(bounds[3], loc[1])
  }
})

const originCounts = {}
const bodyCounts = {}
metaStations.forEach((s) => {
  originCounts[s.o] = (originCounts[s.o] ?? 0) + 1
  bodyCounts[s.b] = (bodyCounts[s.b] ?? 0) + 1
})

const meta = {
  source: file,
  limitesNumericos,
  range: { min: globalMin, max: globalMax },
  totals: {
    stations: metaStations.length,
    located: features.length,
    rows: totalRows,
    params: params.length,
  },
  bounds,
  origins: Object.entries(originCounts)
    .sort((a, b) => b[1] - a[1])
    .map(([id, n]) => ({ id, label: ORIGIN_LABEL[id] ?? id, n })),
  bodies: Object.entries(bodyCounts)
    .sort((a, b) => b[1] - a[1])
    .map(([id, n]) => ({ id, n })),
  params: params.map((p) => ({
    i: p.idx,
    name: p.name,
    label: p.label,
    unit: p.unit,
    g: groupOf(p.name),
    r: p.rows,
    s: p.stations.size,
    q: p.numeric === 0 ? 1 : 0,
  })),
  stations: metaStations,
}

writeFileSync(join(OUT, 'meta.json'), JSON.stringify(meta))
writeFileSync(join(OUT, 'summary.json'), JSON.stringify(summary))
writeFileSync(join(OUT, 'stations.geojson'), JSON.stringify({ type: 'FeatureCollection', features }))

const toISO = (d) => new Date(d * 86400000).toISOString().slice(0, 10)
console.log(`Estaciones con datos: ${metaStations.length} (con ubicación válida: ${features.length})`)
console.log(`Coordenadas inválidas descartadas: ${invalidCoords} · fuera del área: ${outOfArea.length}`)
console.log(`Mediciones con fecha posterior a hoy descartadas: ${futureRows.length}`)
futureRows.slice(0, 10).forEach(([punto, param, t]) => console.log('   fecha futura:', punto, '|', param, '|', toISO(t)))
outOfArea.slice(0, 10).forEach((o) => console.log('   fuera de área:', o.join(' | ')))
console.log(`Parámetros: ${params.length} · Mediciones: ${totalRows} · Rango: ${toISO(globalMin)} → ${toISO(globalMax)}`)
console.log('Estaciones sin ubicación:', metaStations.filter((s) => !s.loc).map((s) => `${s.o}|${s.n}`))
console.log('Estaciones con más de una ubicación reportada:', metaStations.filter((s) => s.m).length)
