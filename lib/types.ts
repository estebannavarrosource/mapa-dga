export type Station = {
  id: string
  /** nombre */
  n: string
  /** organismo */
  o: string
  /** tipo de cuerpo de agua */
  b: string
  loc: boolean
  /** longitud */
  x?: number
  /** latitud */
  y?: number
  /** cantidad de ubicaciones distintas reportadas (si > 1) */
  m?: number
  /** mediciones */
  r: number
  /** primer día (días desde 1970) */
  f: number
  /** último día (días desde 1970) */
  l: number
}

export type ParamMeta = {
  i: number
  name: string
  label: string
  unit: string
  /** grupo para ordenar el selector */
  g: string
  /** mediciones */
  r: number
  /** estaciones */
  s: number
  /** 1 si el parámetro es solo cualitativo (texto) */
  q: 0 | 1
}

export type Meta = {
  source: string
  limitesNumericos: number
  range: { min: number; max: number }
  totals: { stations: number; located: number; rows: number; params: number }
  bounds: [number, number, number, number]
  origins: { id: string; label: string; n: number }[]
  bodies: { id: string; n: number }[]
  params: ParamMeta[]
  stations: Station[]
}

/** [día con decimales, valor, comparador (0 igual, 1 menor a, 2 mayor a), texto?] */
export type Row = [number, number | null, number, string?]

export type History = {
  id: string
  p: { k: number; r: Row[] }[]
}

/** por estación: [parámetro, cantidad, primer día, último día][] */
export type Summary = Record<string, [number, number, number, number][]>

export type Period = 'all' | '10y' | '5y' | '1y'

export type Filters = {
  period: Period
  origin: string
  param: number | null
}
