/**
 * Funciones estadísticas puras. No dependen de React ni del DOM y no
 * redondean: el redondeo se hace solo al presentar.
 *
 * Convenciones (documentadas en la metodología del módulo):
 * - Cuantiles: interpolación lineal en la posición (n - 1) × p sobre los
 *   valores ordenados (equivale al tipo 7 de Hyndman y Fan, el de Excel
 *   PERCENTIL.INC y R por defecto).
 * - Desviación estándar: muestral, divisor n - 1. Requiere n ≥ 2.
 * - Posición histórica: rango medio. Los valores empatados cuentan como
 *   mitad por debajo y mitad por encima:
 *   percentil = (menores + 0,5 × iguales) / n × 100.
 */

export const ascending = (a: number, b: number) => a - b

export function isFiniteNumber(v: unknown): v is number {
  return typeof v === 'number' && Number.isFinite(v)
}

/** Copia ordenada, descartando valores no finitos (nunca los convierte en cero). */
export function sortedFinite(values: readonly number[]): number[] {
  const out: number[] = []
  for (const v of values) if (isFiniteNumber(v)) out.push(v)
  return out.sort(ascending)
}

/** Cuantil con interpolación lineal en (n - 1) × p. `sorted` debe venir ordenado. */
export function quantileSorted(sorted: readonly number[], p: number): number | null {
  const n = sorted.length
  if (n === 0 || !(p >= 0 && p <= 1)) return null
  if (n === 1) return sorted[0]
  const pos = (n - 1) * p
  const lo = Math.floor(pos)
  const hi = Math.ceil(pos)
  if (lo === hi) return sorted[lo]
  return sorted[lo] + (sorted[hi] - sorted[lo]) * (pos - lo)
}

export function quantile(values: readonly number[], p: number) {
  return quantileSorted(sortedFinite(values), p)
}

export function median(values: readonly number[]) {
  return quantile(values, 0.5)
}

/** Media aritmética con suma compensada (Kahan) para mantener precisión. */
export function mean(values: readonly number[]): number | null {
  let n = 0
  let sum = 0
  let comp = 0
  for (const v of values) {
    if (!isFiniteNumber(v)) continue
    const y = v - comp
    const t = sum + y
    comp = t - sum - y
    sum = t
    n++
  }
  return n ? sum / n : null
}

/** Desviación estándar muestral (n - 1). Null con menos de dos valores. */
export function sampleSd(values: readonly number[]): number | null {
  // Algoritmo de Welford: estable numéricamente.
  let n = 0
  let m = 0
  let s = 0
  for (const v of values) {
    if (!isFiniteNumber(v)) continue
    n++
    const d = v - m
    m += d / n
    s += d * (v - m)
  }
  if (n < 2) return null
  return Math.sqrt(s / (n - 1))
}

/** Desviación absoluta mediana (sin factor de escala). */
export function madSorted(sorted: readonly number[], med?: number | null): number | null {
  if (!sorted.length) return null
  const center = med ?? quantileSorted(sorted, 0.5)
  if (center == null) return null
  const dev = sorted.map((v) => Math.abs(v - center)).sort(ascending)
  return quantileSorted(dev, 0.5)
}

export type Describe = {
  n: number
  min: number
  p5: number
  p25: number
  p50: number
  mean: number
  p75: number
  p90: number
  p95: number
  max: number
  /** null si n < 2 */
  sd: number | null
  iqr: number
}

export function describeSorted(sorted: readonly number[]): Describe | null {
  const n = sorted.length
  if (!n) return null
  const q = (p: number) => quantileSorted(sorted, p) as number
  const p25 = q(0.25)
  const p75 = q(0.75)
  return {
    n,
    min: sorted[0],
    p5: q(0.05),
    p25,
    p50: q(0.5),
    mean: mean(sorted) as number,
    p75,
    p90: q(0.9),
    p95: q(0.95),
    max: sorted[n - 1],
    sd: sampleSd(sorted),
    iqr: p75 - p25,
  }
}

export function describe(values: readonly number[]) {
  return describeSorted(sortedFinite(values))
}

/** Primer índice con sorted[i] >= x */
export function lowerBound(sorted: ArrayLike<number>, x: number, lo = 0, hi = sorted.length) {
  while (lo < hi) {
    const mid = (lo + hi) >>> 1
    if (sorted[mid] < x) lo = mid + 1
    else hi = mid
  }
  return lo
}

/** Primer índice con sorted[i] > x */
export function upperBound(sorted: ArrayLike<number>, x: number, lo = 0, hi = sorted.length) {
  while (lo < hi) {
    const mid = (lo + hi) >>> 1
    if (sorted[mid] <= x) lo = mid + 1
    else hi = mid
  }
  return lo
}

export type Rank = {
  /** observaciones de referencia */
  n: number
  /** estrictamente menores */
  below: number
  /** iguales */
  equal: number
  /** estrictamente mayores */
  above: number
  /** percentil por rango medio (0-100) */
  percentile: number
}

/** Posición de `x` dentro de una distribución de referencia ordenada. */
export function percentileRank(sorted: readonly number[], x: number): Rank | null {
  const n = sorted.length
  if (!n || !isFiniteNumber(x)) return null
  const below = lowerBound(sorted, x)
  const upTo = upperBound(sorted, x)
  const equal = upTo - below
  return { n, below, equal, above: n - upTo, percentile: ((below + 0.5 * equal) / n) * 100 }
}

/** Inserta manteniendo el orden (para referencias incrementales). */
export function insertSorted(sorted: number[], x: number) {
  sorted.splice(upperBound(sorted, x), 0, x)
}

/** Función de distribución normal estándar acumulada (Abramowitz-Stegun 7.1.26 vía erf). */
export function normalCdf(z: number) {
  const t = 1 / (1 + 0.3275911 * (Math.abs(z) / Math.SQRT2))
  const y =
    1 -
    ((((1.061405429 * t - 1.453152027) * t + 1.421413741) * t - 0.284496736) * t + 0.254829592) *
      t *
      Math.exp(-(z * z) / 2)
  return z >= 0 ? 0.5 * (1 + y) : 0.5 * (1 - y)
}

/** Garantiza que un número a mostrar o exportar nunca sea NaN/Infinity. */
export function safe(v: number | null | undefined): number | null {
  return isFiniteNumber(v) ? v : null
}
