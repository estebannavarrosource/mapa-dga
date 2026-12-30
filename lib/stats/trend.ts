import { normalCdf, quantileSorted, ascending } from './core.ts'
import { dailyMedians, type Obs } from './series.ts'

export type MannKendall = {
  n: number
  S: number
  /** varianza de S con corrección por empates */
  varS: number
  z: number
  /** p bilateral */
  p: number
  /** tau-b aproximado (tau-a) = S / (n(n-1)/2) */
  tau: number
  ties: number
}

/**
 * Prueba de Mann-Kendall bilateral con corrección por empates:
 * Var(S) = [n(n-1)(2n+5) - Σ t(t-1)(2t+5)] / 18, con corrección de continuidad.
 */
export function mannKendall(values: readonly number[]): MannKendall | null {
  const n = values.length
  if (n < 3) return null
  let S = 0
  for (let i = 0; i < n - 1; i++) {
    const vi = values[i]
    for (let j = i + 1; j < n; j++) {
      const d = values[j] - vi
      if (d > 0) S++
      else if (d < 0) S--
    }
  }
  const counts = new Map<number, number>()
  for (const v of values) counts.set(v, (counts.get(v) ?? 0) + 1)
  let tieTerm = 0
  let ties = 0
  for (const t of counts.values()) {
    if (t > 1) {
      tieTerm += t * (t - 1) * (2 * t + 5)
      ties += t
    }
  }
  const varS = (n * (n - 1) * (2 * n + 5) - tieTerm) / 18
  let z = 0
  if (varS > 0) {
    if (S > 0) z = (S - 1) / Math.sqrt(varS)
    else if (S < 0) z = (S + 1) / Math.sqrt(varS)
  }
  const p = varS > 0 ? Math.min(1, 2 * (1 - normalCdf(Math.abs(z)))) : 1
  return { n, S, varS, z, p, tau: S / ((n * (n - 1)) / 2), ties }
}

/** Pendiente de Sen: mediana de las pendientes entre todos los pares (x distintos). */
export function senSlope(xs: readonly number[], ys: readonly number[]): number | null {
  const n = Math.min(xs.length, ys.length)
  const slopes: number[] = []
  for (let i = 0; i < n - 1; i++) {
    for (let j = i + 1; j < n; j++) {
      const dx = xs[j] - xs[i]
      if (dx !== 0) slopes.push((ys[j] - ys[i]) / dx)
    }
  }
  if (!slopes.length) return null
  slopes.sort(ascending)
  return quantileSorted(slopes, 0.5)
}

export type TrendStatus = 'insufficient' | 'increasing' | 'decreasing' | 'not-significant'

export type TrendResult = {
  status: TrendStatus
  /** fechas distintas (medianas diarias) usadas */
  nDates: number
  minDates: number
  alpha: number
  mk: MannKendall | null
  /** unidades del parámetro por año */
  slopePerYear: number | null
  /** recta de Sen: y = intercept + slope × (día) para dibujarla */
  intercept: number | null
  firstDay: number | null
  lastDay: number | null
  warnings: string[]
}

/** Límite de fechas para mantener el cálculo O(n²) acotado en series muy densas. */
export const TREND_MAX_DATES = 4000

export function trendAnalysis(obs: readonly Obs[], opts: { alpha?: number; minDates?: number } = {}): TrendResult {
  const alpha = opts.alpha ?? 0.05
  const minDates = opts.minDates ?? 8
  let daily = dailyMedians(obs)
  const warnings: string[] = []
  if (daily.length > TREND_MAX_DATES) {
    warnings.push(
      `La serie tiene ${daily.length} fechas; se usaron las ${TREND_MAX_DATES} más recientes para acotar el cálculo.`,
    )
    daily = daily.slice(-TREND_MAX_DATES)
  }
  const base: TrendResult = {
    status: 'insufficient',
    nDates: daily.length,
    minDates,
    alpha,
    mk: null,
    slopePerYear: null,
    intercept: null,
    firstDay: daily[0]?.day ?? null,
    lastDay: daily[daily.length - 1]?.day ?? null,
    warnings,
  }
  if (daily.length < minDates) return base
  const xs = daily.map((d) => d.day)
  const ys = daily.map((d) => d.value)
  const mk = mannKendall(ys)
  const slope = senSlope(xs, ys)
  let intercept: number | null = null
  if (slope != null) {
    const resid = xs.map((x, i) => ys[i] - slope * x).sort(ascending)
    intercept = quantileSorted(resid, 0.5)
  }
  if (daily.length < 20) warnings.push('Con menos de 20 fechas la prueba tiene baja potencia: puede no detectar tendencias reales.')
  warnings.push(
    'La prueba supone observaciones independientes. La autocorrelación, la estacionalidad y los cambios de método o laboratorio pueden producir tendencias aparentes.',
  )
  const significant = mk != null && mk.p < alpha
  return {
    ...base,
    mk,
    slopePerYear: slope != null ? slope * 365.25 : null,
    intercept,
    status: !significant || mk!.S === 0 ? 'not-significant' : mk!.S > 0 ? 'increasing' : 'decreasing',
  }
}
