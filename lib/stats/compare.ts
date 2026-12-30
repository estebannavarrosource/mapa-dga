import { describeSorted, sortedFinite, quantileSorted } from './core.ts'
import { CMP_ABOVE, CMP_BELOW, isQuantified, relativeChange, type Obs, type ScaleKind } from './series.ts'

/** Ventana temporal semiabierta [from, to) en días desde 1970. */
export type Window = { from: number; to: number }

export type CompareSeries = {
  /** identificador de serie: estación + parámetro (el parámetro ya incluye fracción y unidad) */
  key: string
  stationId: string
  /** organismo informante: fuente */
  source: string
  obs: readonly Obs[]
}

export type Aggregation = 'all' | 'station-median'

export type PeriodStats = {
  window: Window
  firstT: number | null
  lastT: number | null
  stations: number
  /** observaciones cuantificadas usadas (en mediana por estación: número de estaciones) */
  n: number
  /** mediciones cuantificadas subyacentes */
  measurements: number
  censored: number
  mean: number | null
  median: number | null
  min: number | null
  max: number | null
  p95: number | null
  sd: number | null
  /** proporción de mediciones por mes (0-11) */
  months: number[]
}

export type CompareResult = {
  a: PeriodStats
  b: PeriodStats
  diff: Record<'mean' | 'median' | 'min' | 'max' | 'p95' | 'sd', { abs: number | null; pct: number | null }>
  included: string[]
  excluded: string[]
  aggregation: Aggregation
  warnings: string[]
}

function inWindow(t: number, w: Window) {
  return t >= w.from && t < w.to
}

function periodStats(series: readonly CompareSeries[], w: Window, agg: Aggregation): PeriodStats {
  let firstT: number | null = null
  let lastT: number | null = null
  let censored = 0
  let measurements = 0
  const months = new Array(12).fill(0)
  const pooled: number[] = []
  const medians: number[] = []
  let stations = 0
  for (const s of series) {
    const vals: number[] = []
    for (const o of s.obs) {
      if (!inWindow(o.t, w)) continue
      if (o.c === CMP_BELOW || o.c === CMP_ABOVE) censored++
      if (!isQuantified(o)) continue
      vals.push(o.v)
      measurements++
      months[new Date(Math.floor(o.t) * 86400000).getUTCMonth()]++
      if (firstT == null || o.t < firstT) firstT = o.t
      if (lastT == null || o.t > lastT) lastT = o.t
    }
    if (!vals.length) continue
    stations++
    if (agg === 'all') for (const v of vals) pooled.push(v)
    else medians.push(quantileSorted(sortedFinite(vals), 0.5) as number)
  }
  const d = describeSorted(sortedFinite(agg === 'all' ? pooled : medians))
  const total = months.reduce((a, b) => a + b, 0)
  return {
    window: w,
    firstT,
    lastT,
    stations,
    n: d?.n ?? 0,
    measurements,
    censored,
    mean: d?.mean ?? null,
    median: d?.p50 ?? null,
    min: d?.min ?? null,
    max: d?.max ?? null,
    p95: d?.p95 ?? null,
    sd: d?.sd ?? null,
    months: months.map((m) => (total ? m / total : 0)),
  }
}

function hasData(s: CompareSeries, w: Window) {
  return s.obs.some((o) => inWindow(o.t, w) && isQuantified(o))
}

/**
 * Compara dos períodos de un mismo parámetro. Con `requireBoth`, solo se usan
 * las series con mediciones cuantificadas en ambos períodos.
 */
export function comparePeriods(
  series: readonly CompareSeries[],
  A: Window,
  B: Window,
  opts: { requireBoth: boolean; aggregation: Aggregation; kind: ScaleKind },
): CompareResult {
  const included: CompareSeries[] = []
  const excluded: string[] = []
  for (const s of series) {
    const inA = hasData(s, A)
    const inB = hasData(s, B)
    if (!inA && !inB) continue
    if (opts.requireBoth && !(inA && inB)) excluded.push(s.key)
    else included.push(s)
  }
  const a = periodStats(included, A, opts.aggregation)
  const b = periodStats(included, B, opts.aggregation)
  const keys = ['mean', 'median', 'min', 'max', 'p95', 'sd'] as const
  const diff = Object.fromEntries(
    keys.map((k) => {
      const va = a[k]
      const vb = b[k]
      const abs = va != null && vb != null ? vb - va : null
      return [k, { abs, pct: k === 'sd' ? null : relativeChange(va, vb, opts.kind) }]
    }),
  ) as CompareResult['diff']

  const warnings: string[] = []
  if (a.n === 0 || b.n === 0) warnings.push('Uno de los períodos no tiene mediciones cuantificadas comparables.')
  if (a.n > 0 && b.n > 0) {
    if (a.n < 5 || b.n < 5) warnings.push('Al menos un período tiene menos de 5 valores: la comparación es poco robusta.')
    if (a.stations !== b.stations)
      warnings.push(`La cobertura difiere: ${a.stations} estaciones en el período A y ${b.stations} en el período B.`)
    const ra = a.measurements / Math.max(1, a.stations)
    const rb = b.measurements / Math.max(1, b.stations)
    if (Math.max(ra, rb) / Math.max(1e-9, Math.min(ra, rb)) >= 2)
      warnings.push('La frecuencia de muestreo por estación difiere más del doble entre períodos.')
    const tvd = a.months.reduce((s, p, i) => s + Math.abs(p - b.months[i]), 0) / 2
    if (tvd > 0.35)
      warnings.push('Los meses representados en cada período son distintos: la estacionalidad puede influir en la diferencia.')
  }
  const totalA = a.measurements + a.censored
  const totalB = b.measurements + b.censored
  if ((totalA && a.censored / totalA > 0.1) || (totalB && b.censored / totalB > 0.1))
    warnings.push('Más del 10 % de los resultados de algún período fue informado bajo o sobre límite analítico y quedó fuera de los estadísticos.')

  return {
    a,
    b,
    diff,
    included: included.map((s) => s.key),
    excluded,
    aggregation: opts.aggregation,
    warnings,
  }
}
