import { insertSorted, quantileSorted } from './core.ts'
import { isQuantified, type Obs } from './series.ts'

export type AnomalyMethod = 'max' | 'min' | 'iqr' | 'mad' | 'p95' | 'p5' | 'abrupt'

export const METHOD_LABEL: Record<AnomalyMethod, string> = {
  max: 'Nuevo máximo histórico',
  min: 'Nuevo mínimo histórico',
  iqr: 'Fuera de Q1 − 1,5×IQR / Q3 + 1,5×IQR',
  mad: 'Puntuación Z modificada (MAD) > 3,5',
  p95: 'Sobre el percentil 95',
  p5: 'Bajo el percentil 5',
  abrupt: 'Cambio abrupto respecto de la medición anterior',
}

export type AnomalyConfig = {
  /** mínimo de observaciones cuantificadas anteriores */
  minN: number
  extremes: boolean
  iqr: boolean
  iqrK: number
  mad: boolean
  madThreshold: number
  percentiles: boolean
  abrupt: boolean
}

export const DEFAULT_ANOMALY_CONFIG: AnomalyConfig = {
  minN: 20,
  extremes: true,
  iqr: true,
  iqrK: 1.5,
  mad: true,
  madThreshold: 3.5,
  percentiles: false,
  abrupt: true,
}

export type AnomalyReference = {
  n: number
  median: number
  min: number
  max: number
  q1: number
  q3: number
  p5: number
  p95: number
  mad: number
}

export type Anomaly = {
  t: number
  v: number
  methods: AnomalyMethod[]
  direction: 'high' | 'low'
  ref: AnomalyReference
  /** puntuación Z modificada, si se pudo calcular */
  modZ: number | null
  prev: { t: number; v: number } | null
}

/**
 * k-ésimo menor (0-based) de |s[i] - m| usando que las desviaciones forman dos
 * secuencias ordenadas a cada lado de m. O(log n).
 */
function kthDeviation(s: readonly number[], m: number, p: number, k: number) {
  const la = p
  const lb = s.length - p
  const L = (i: number) => m - s[p - 1 - i]
  const R = (i: number) => s[p + i] - m
  const count = k + 1
  let lo = Math.max(0, count - lb)
  let hi = Math.min(count, la)
  while (lo <= hi) {
    const i = (lo + hi) >> 1
    const j = count - i
    if (i < la && j > 0 && R(j - 1) > L(i)) lo = i + 1
    else if (i > 0 && j < lb && L(i - 1) > R(j)) hi = i - 1
    else {
      const a = i > 0 ? L(i - 1) : -Infinity
      const b = j > 0 ? R(j - 1) : -Infinity
      return Math.max(a, b)
    }
  }
  return NaN
}

/** MAD exacto (misma interpolación que la mediana) sobre una referencia ordenada, en O(log n). */
export function madFast(sorted: readonly number[], med: number) {
  const n = sorted.length
  if (!n) return null
  let p = 0
  let hiB = n
  while (p < hiB) {
    const mid = (p + hiB) >>> 1
    if (sorted[mid] < med) p = mid + 1
    else hiB = mid
  }
  const pos = (n - 1) * 0.5
  const a = kthDeviation(sorted, med, p, Math.floor(pos))
  const b = kthDeviation(sorted, med, p, Math.ceil(pos))
  return a + (b - a) * (pos - Math.floor(pos))
}

/**
 * Detecta mediciones fuera del comportamiento histórico de una serie.
 * - La referencia de cada medición incluye solo observaciones cuantificadas
 *   con fecha estrictamente anterior (excluye la evaluada y las simultáneas).
 * - Solo se evalúan mediciones cuantificadas dentro de [from, to).
 * - No modifica ni descarta valores.
 */
export function detectAnomalies(
  obs: readonly Obs[],
  window: { from: number; to: number },
  config: AnomalyConfig = DEFAULT_ANOMALY_CONFIG,
): Anomaly[] {
  const out: Anomaly[] = []
  const ref: number[] = []
  const diffs: number[] = []
  let prev: { t: number; v: number } | null = null
  let i = 0
  const n = obs.length
  while (i < n) {
    const t = obs[i].t
    let j = i
    while (j < n && obs[j].t === t) j++
    const group: Obs[] = []
    for (let k = i; k < j; k++) if (isQuantified(obs[k])) group.push(obs[k])

    if (t >= window.from && t < window.to && ref.length >= config.minN) {
      const q1 = quantileSorted(ref, 0.25) as number
      const q3 = quantileSorted(ref, 0.75) as number
      const med = quantileSorted(ref, 0.5) as number
      const p5 = quantileSorted(ref, 0.05) as number
      const p95 = quantileSorted(ref, 0.95) as number
      const min = ref[0]
      const max = ref[ref.length - 1]
      const iqr = q3 - q1
      const mad = config.mad ? (madFast(ref, med) as number) : NaN
      let abruptLimit: number | null = null
      if (config.abrupt && diffs.length >= config.minN) {
        const d1 = quantileSorted(diffs, 0.25) as number
        const d3 = quantileSorted(diffs, 0.75) as number
        abruptLimit = d3 + 3 * (d3 - d1)
      }
      for (const o of group) {
        const v = o.v as number
        const methods: AnomalyMethod[] = []
        if (config.extremes && v > max) methods.push('max')
        if (config.extremes && v < min) methods.push('min')
        if (config.iqr && (v < q1 - config.iqrK * iqr || v > q3 + config.iqrK * iqr)) methods.push('iqr')
        let modZ: number | null = null
        if (config.mad && mad > 0) {
          modZ = (0.6745 * (v - med)) / mad
          if (Math.abs(modZ) > config.madThreshold) methods.push('mad')
        }
        if (config.percentiles && v > p95) methods.push('p95')
        if (config.percentiles && v < p5) methods.push('p5')
        if (abruptLimit != null && prev && Math.abs(v - prev.v) > abruptLimit && Math.abs(v - prev.v) > 0) methods.push('abrupt')
        if (methods.length) {
          out.push({
            t: o.t,
            v,
            methods,
            direction: v >= med ? 'high' : 'low',
            ref: { n: ref.length, median: med, min, max, q1, q3, p5, p95, mad: Number.isFinite(mad) ? mad : 0 },
            modZ,
            prev,
          })
        }
      }
    }
    for (const o of group) {
      const v = o.v as number
      if (prev) insertSorted(diffs, Math.abs(v - prev.v))
      insertSorted(ref, v)
    }
    if (group.length) {
      const last = group[group.length - 1]
      prev = { t: last.t, v: last.v as number }
    }
    i = j
  }
  return out
}
