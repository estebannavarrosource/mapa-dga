export type BasinLevel = 'cuenca' | 'subcuenca' | 'subsubcuenca'

export const BASIN_LEVELS: { value: BasinLevel; label: string; plural: string; file: string }[] = [
  { value: 'cuenca', label: 'Cuenca', plural: 'Cuencas', file: '/geo/rm/cuencas.geojson' },
  { value: 'subcuenca', label: 'Subcuenca', plural: 'Subcuencas', file: '/geo/rm/subcuencas.geojson' },
  { value: 'subsubcuenca', label: 'Subsubcuenca', plural: 'Subsubcuencas', file: '/geo/rm/subsubcuencas.geojson' },
]

export const REGION_LIMIT_FILE = '/geo/rm/limite-rm.geojson'
export const CATALOG_FILE = '/geo/rm/catalogo.csv'

export type CatalogEntry = Pick<BasinProps, 'nivel' | 'codigo_bna' | 'nombre' | 'cod_cuenca' | 'cod_subcuenca' | 'rm_bna'>

/** Catálogo liviano (punto y coma, UTF-8 con BOM) para los filtros dependientes sin descargar otros niveles. */
export function parseCatalog(text: string): CatalogEntry[] {
  const lines = text.replace(/^\uFEFF/, '').split(/\r?\n/).filter(Boolean)
  const head = lines[0].split(';')
  const col = (name: string) => head.indexOf(name)
  const [iN, iC, iName, iCu, iSc, iRm] = ['nivel', 'codigo_bna', 'nombre', 'cod_cuenca', 'cod_subcuenca', 'rm_bna'].map(col)
  return lines.slice(1).map((l) => {
    const c = l.split(';')
    return {
      nivel: c[iN] as BasinLevel,
      codigo_bna: c[iC],
      nombre: c[iName],
      cod_cuenca: c[iCu],
      cod_subcuenca: c[iSc] || null,
      rm_bna: c[iRm] === 'True',
    }
  })
}
export const BASIN_ATTRIBUTION = 'DGA · BNA 2000 / SUBDERE · DPA 2023'

/** Generado con scripts/build-canales.mjs: canales con algún tramo dentro de la RM. */
export const CANALS_FILE = '/geo/rm/canales-riego.geojson'
export const CANALS_ATTRIBUTION = 'Canales de riego: DGA'

export type CanalProps = {
  cod: string
  nombre: string | null
  tipo: string | null
  fuente: string | null
  long_m: number | null
}
export type CanalCollection = GeoJSON.FeatureCollection<GeoJSON.LineString | GeoJSON.MultiLineString, CanalProps>

export type BasinProps = {
  nivel: BasinLevel
  codigo_bna: string
  nombre: string
  nombre_bna: string
  cod_cuenca: string
  cod_subcuenca: string | null
  cod_subsubcuenca: string | null
  id_ide: string
  cod_region_bna: string
  rm_bna: boolean
  area_total_km2: number
  area_rm_km2: number
}

type AreaGeometry = GeoJSON.Polygon | GeoJSON.MultiPolygon
export type BasinFeature = GeoJSON.Feature<AreaGeometry, BasinProps>
export type BasinCollection = GeoJSON.FeatureCollection<AreaGeometry, BasinProps>
export type LimitCollection = GeoJSON.FeatureCollection<AreaGeometry>

export type BBox = [number, number, number, number]

export type BasinState = {
  active: boolean
  level: BasinLevel
  includeBorder: boolean
  cuenca: string | null
  subcuenca: string | null
  selected: string | null
}

export const DEFAULT_BASIN_STATE: BasinState = {
  active: false,
  level: 'subcuenca',
  includeBorder: false,
  cuenca: null,
  subcuenca: null,
  selected: null,
}

export function normalizeText(s: string): string {
  return s
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim()
}

function polygons(g: AreaGeometry): GeoJSON.Position[][][] {
  return g.type === 'Polygon' ? [g.coordinates] : g.coordinates
}

export function bbox(g: AreaGeometry): BBox {
  let minX = Infinity
  let minY = Infinity
  let maxX = -Infinity
  let maxY = -Infinity
  for (const poly of polygons(g))
    for (const [x, y] of poly[0]) {
      if (x < minX) minX = x
      if (y < minY) minY = y
      if (x > maxX) maxX = x
      if (y > maxY) maxY = y
    }
  return [minX, minY, maxX, maxY]
}

export function unionBBox(boxes: BBox[]): BBox | null {
  if (!boxes.length) return null
  return boxes.reduce((a, b) => [Math.min(a[0], b[0]), Math.min(a[1], b[1]), Math.max(a[2], b[2]), Math.max(a[3], b[3])])
}

function inRing([x, y]: [number, number], ring: GeoJSON.Position[]): boolean {
  let inside = false
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, yi] = ring[i]
    const [xj, yj] = ring[j]
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside
  }
  return inside
}

/** Ray casting sobre Polygon y MultiPolygon; los anillos interiores se tratan como huecos. */
export function pointInGeometry(pt: [number, number], g: AreaGeometry, box?: BBox): boolean {
  if (box && (pt[0] < box[0] || pt[0] > box[2] || pt[1] < box[1] || pt[1] > box[3])) return false
  for (const poly of polygons(g)) {
    if (!inRing(pt, poly[0])) continue
    let inHole = false
    for (let k = 1; k < poly.length; k++) if (inRing(pt, poly[k])) inHole = true
    if (!inHole) return true
  }
  return false
}

export type IndexedArea<P> = { props: P; geometry: AreaGeometry; box: BBox }

export function indexAreas<P>(features: GeoJSON.Feature<AreaGeometry, P>[]): IndexedArea<P>[] {
  return features.map((f) => ({ props: f.properties, geometry: f.geometry, box: bbox(f.geometry) }))
}

export type StationPoint = { id: string; x: number; y: number }

export type BasinMatch =
  | { status: 'fuera-rm' }
  | { status: 'sin-coincidencia' }
  | { status: 'unica'; code: string }
  | { status: 'limite'; codes: string[] }

/**
 * Primero se verifica la pertenencia al límite regional y luego a los polígonos completos del nivel.
 * Nunca se asigna la unidad más cercana: sin coincidencia se informa como tal.
 */
export function assignStations(
  stations: StationPoint[],
  limit: IndexedArea<unknown>[],
  units: IndexedArea<BasinProps>[],
): Map<string, BasinMatch> {
  const out = new Map<string, BasinMatch>()
  for (const s of stations) {
    const pt: [number, number] = [s.x, s.y]
    if (!limit.some((l) => pointInGeometry(pt, l.geometry, l.box))) {
      out.set(s.id, { status: 'fuera-rm' })
      continue
    }
    const codes = units.filter((u) => pointInGeometry(pt, u.geometry, u.box)).map((u) => u.props.codigo_bna)
    if (codes.length === 0) out.set(s.id, { status: 'sin-coincidencia' })
    else if (codes.length === 1) out.set(s.id, { status: 'unica', code: codes[0] })
    else out.set(s.id, { status: 'limite', codes })
  }
  return out
}

export function matchesCode(m: BasinMatch | undefined, code: string): boolean {
  if (!m) return false
  if (m.status === 'unica') return m.code === code
  if (m.status === 'limite') return m.codes.includes(code)
  return false
}

/** Conteo sin duplicados: una estación en límite suma una sola vez al total, no una vez por unidad. */
export function countByUnit(matches: Map<string, BasinMatch>) {
  const unique: Record<string, number> = {}
  const border: Record<string, number> = {}
  let inRegion = 0
  let noMatch = 0
  let onBorder = 0
  for (const m of matches.values()) {
    if (m.status === 'fuera-rm') continue
    inRegion++
    if (m.status === 'sin-coincidencia') noMatch++
    else if (m.status === 'unica') unique[m.code] = (unique[m.code] ?? 0) + 1
    else {
      onBorder++
      for (const c of m.codes) border[c] = (border[c] ?? 0) + 1
    }
  }
  return { unique, border, inRegion, noMatch, onBorder }
}

export function visibleUnits(features: BasinFeature[], s: Pick<BasinState, 'includeBorder' | 'cuenca' | 'subcuenca' | 'level'>) {
  return features.filter(
    (f) =>
      (s.includeBorder || f.properties.rm_bna === true) &&
      (!s.cuenca || f.properties.cod_cuenca === s.cuenca) &&
      (!s.subcuenca || s.level !== 'subsubcuenca' || f.properties.cod_subcuenca === s.subcuenca),
  )
}

export function searchUnits(features: BasinFeature[], q: string) {
  const n = normalizeText(q)
  if (!n) return features
  return features.filter(
    (f) =>
      f.properties.codigo_bna.toLowerCase().includes(n) ||
      normalizeText(f.properties.nombre).includes(n) ||
      normalizeText(f.properties.nombre_bna).includes(n),
  )
}
