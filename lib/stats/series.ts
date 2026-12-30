import { normalize } from '../format.ts'
import { quantileSorted, sortedFinite } from './core.ts'

/**
 * Una observación tal como viene del reporte.
 * t: días desde 1970 (con fracción horaria). v: valor numérico o null si el
 * resultado no es numérico. c: comparador 0 igual, 1 "menor a", 2 "mayor a".
 */
export type Obs = { t: number; v: number | null; c: number; text?: string }

export const CMP_EQUAL = 0
export const CMP_BELOW = 1
export const CMP_ABOVE = 2

/** Cuantificado: valor numérico finito informado como "igual". */
export function isQuantified(o: Obs): o is Obs & { v: number } {
  return o.c === CMP_EQUAL && o.v != null && Number.isFinite(o.v)
}

export function quantifiedValues(obs: readonly Obs[]) {
  const out: number[] = []
  for (const o of obs) if (isQuantified(o)) out.push(o.v)
  return out
}

export type StatusCount = {
  total: number
  quantified: number
  /** informados como "menor a" (bajo límite analítico) */
  below: number
  /** informados como "mayor a" (sobre límite analítico) */
  above: number
  /** sin valor numérico utilizable */
  noInfo: number
}

export function countStatus(obs: readonly Obs[]): StatusCount {
  const c: StatusCount = { total: 0, quantified: 0, below: 0, above: 0, noInfo: 0 }
  for (const o of obs) {
    c.total++
    if (o.v == null || !Number.isFinite(o.v)) c.noInfo++
    else if (o.c === CMP_BELOW) c.below++
    else if (o.c === CMP_ABOVE) c.above++
    else c.quantified++
  }
  return c
}

/** Mediana diaria de los valores cuantificados. Las fechas quedan ordenadas. */
export function dailyMedians(obs: readonly Obs[]) {
  const byDay = new Map<number, number[]>()
  for (const o of obs) {
    if (!isQuantified(o)) continue
    const d = Math.floor(o.t)
    const list = byDay.get(d)
    if (list) list.push(o.v)
    else byDay.set(d, [o.v])
  }
  return [...byDay.entries()]
    .sort((a, b) => a[0] - b[0])
    .map(([day, vals]) => ({ day, value: quantileSorted(sortedFinite(vals), 0.5) as number, n: vals.length }))
}

/**
 * Escala de medición. En escalas de intervalo (pH, temperatura en °C,
 * potencial redox) el cero no es ausencia, por lo que no se calculan razones
 * ni variaciones porcentuales.
 */
export type ScaleKind = 'ratio' | 'interval'

export function scaleKind(name: string, unit: string): ScaleKind {
  const n = normalize(name)
  const u = normalize(unit)
  if (/^potencial de hidrogeno|^ph$/.test(n) || u.includes('unidad ph')) return 'interval'
  if (/^temperatura/.test(n) || u.includes('°c') || u === 'c') return 'interval'
  if (/^potencial redox/.test(n) || u === 'mv') return 'interval'
  return 'ratio'
}

/** Variación porcentual (b respecto de a) solo cuando es matemáticamente válida. */
export function relativeChange(a: number | null, b: number | null, kind: ScaleKind): number | null {
  if (kind !== 'ratio' || a == null || b == null) return null
  if (!Number.isFinite(a) || !Number.isFinite(b) || a <= 0 || b < 0) return null
  return ((b - a) / a) * 100
}

export function ratio(value: number | null, ref: number | null, kind: ScaleKind): number | null {
  if (kind !== 'ratio' || value == null || ref == null) return null
  if (!Number.isFinite(value) || !Number.isFinite(ref) || ref <= 0 || value < 0) return null
  return value / ref
}

export type Fraction = 'Total' | 'Disuelta' | 'No aplica'

/** Fracción analítica deducida del nombre del parámetro, tal como viene en el reporte. */
export function fractionOf(name: string): Fraction {
  const n = normalize(name)
  if (/ total$/.test(n)) return 'Total'
  if (/ disuelt[oa]$/.test(n)) return 'Disuelta'
  return 'No aplica'
}

/** Ordena por tiempo sin mutar; estable para fechas duplicadas. */
export function sortByTime<T extends { t: number }>(obs: readonly T[]) {
  return obs
    .map((o, i) => [o, i] as const)
    .sort((a, b) => a[0].t - b[0].t || a[1] - b[1])
    .map(([o]) => o)
}
