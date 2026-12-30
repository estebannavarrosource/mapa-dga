import { formatLongDay, formatPct, formatRatio, formatStat } from '../format.ts'
import { describeSorted, percentileRank, sortedFinite, type Describe, type Rank } from './core.ts'
import { CMP_ABOVE, CMP_BELOW, isQuantified, ratio, type Obs, type ScaleKind } from './series.ts'

export type InterpretStatus =
  | 'no-data'
  | 'censored-low'
  | 'censored-high'
  | 'insufficient'
  | 'new-max'
  | 'new-min'
  | 'above'
  | 'below'
  | 'central'
  | 'typical'

export type Interpretation = {
  status: InterpretStatus
  latest: Obs | null
  /** distribución de referencia: mediciones cuantificadas anteriores a la última */
  ref: Describe | null
  refCensored: number
  rank: Rank | null
  ratio: number | null
  diffAbs: number | null
  diffPct: number | null
  previousMax: { t: number; v: number } | null
  previousMin: { t: number; v: number } | null
  sentences: string[]
}

export type InterpretParam = { label: string; unit: string; kind: ScaleKind }

const lc = (s: string) => s.charAt(0).toLowerCase() + s.slice(1)

/**
 * Interpretación determinística de la última medición numérica respecto de
 * las mediciones cuantificadas anteriores de la misma serie. No usa IA:
 * reglas matemáticas fijas y plantillas de texto.
 */
export function interpretLatest(obs: readonly Obs[], param: InterpretParam, minN = 20): Interpretation {
  let li = -1
  for (let i = obs.length - 1; i >= 0; i--) {
    if (obs[i].v != null && Number.isFinite(obs[i].v as number)) {
      li = i
      break
    }
  }
  const base: Interpretation = {
    status: 'no-data',
    latest: null,
    ref: null,
    refCensored: 0,
    rank: null,
    ratio: null,
    diffAbs: null,
    diffPct: null,
    previousMax: null,
    previousMin: null,
    sentences: [],
  }
  if (li < 0) {
    base.sentences.push('No hay mediciones numéricas de este parámetro en el período seleccionado.')
    return base
  }
  const latest = obs[li]
  const priorVals: number[] = []
  let refCensored = 0
  let pmax: { t: number; v: number } | null = null
  let pmin: { t: number; v: number } | null = null
  for (const o of obs) {
    if (o.t >= latest.t) continue
    if (o.c === CMP_BELOW || o.c === CMP_ABOVE) refCensored++
    if (!isQuantified(o)) continue
    priorVals.push(o.v)
    if (!pmax || o.v > pmax.v) pmax = { t: o.t, v: o.v }
    if (!pmin || o.v < pmin.v) pmin = { t: o.t, v: o.v }
  }
  const sorted = sortedFinite(priorVals)
  const ref = describeSorted(sorted)
  const v = latest.v as number
  const unit = param.unit ? ` ${param.unit}` : ''
  const name = lc(param.label)
  const cmpWord = latest.c === CMP_BELOW ? 'menor a ' : latest.c === CMP_ABOVE ? 'mayor a ' : ''
  const s: string[] = [`La última medición de ${name} fue ${cmpWord}${formatStat(v)}${unit}, registrada el ${formatLongDay(latest.t)}.`]
  const res: Interpretation = { ...base, latest, ref, refCensored, previousMax: pmax, previousMin: pmin, sentences: s }
  const sampleSentence = () => {
    const n = ref?.n ?? 0
    let txt = `La comparación considera ${n} ${n === 1 ? 'medición cuantificada anterior' : 'mediciones cuantificadas anteriores'} de esta estación`
    if (refCensored) txt += ` y excluye ${refCensored} ${refCensored === 1 ? 'resultado informado' : 'resultados informados'} bajo o sobre límite analítico`
    s.push(txt + '.')
  }

  if (latest.c === CMP_BELOW || latest.c === CMP_ABOVE) {
    res.status = latest.c === CMP_BELOW ? 'censored-low' : 'censored-high'
    s.push(
      latest.c === CMP_BELOW
        ? 'El laboratorio informó el resultado bajo su límite analítico, por lo que no se conoce el valor exacto y no se ubica con precisión en la distribución histórica.'
        : 'El laboratorio informó el resultado sobre su límite analítico, por lo que no se conoce el valor exacto y no se ubica con precisión en la distribución histórica.',
    )
    if (ref) {
      if (latest.c === CMP_BELOW && v <= ref.p50)
        s.push(`Como ese límite es menor o igual que la mediana histórica (${formatStat(ref.p50)}${unit}), el valor real también está bajo la mediana.`)
      if (latest.c === CMP_ABOVE && v >= ref.p50)
        s.push(`Como ese límite es mayor o igual que la mediana histórica (${formatStat(ref.p50)}${unit}), el valor real también está sobre la mediana.`)
    }
    sampleSentence()
    return res
  }

  if (!ref || ref.n < minN) {
    res.status = 'insufficient'
    if (ref) {
      res.rank = percentileRank(sorted, v)
      res.diffAbs = v - ref.p50
      s.push(
        `Hay ${ref.n} ${ref.n === 1 ? 'medición cuantificada anterior' : 'mediciones cuantificadas anteriores'}; se requieren al menos ${minN} para describir el comportamiento histórico habitual con confianza.`,
      )
    } else {
      s.push('No hay mediciones cuantificadas anteriores con las que comparar este valor.')
    }
    return res
  }

  const rank = percentileRank(sorted, v) as Rank
  res.rank = rank
  res.diffAbs = v - ref.p50
  res.ratio = ratio(v, ref.p50, param.kind)
  res.diffPct = res.ratio != null ? (res.ratio - 1) * 100 : null

  const relation = (() => {
    if (v === ref.p50) return 'es igual a la mediana histórica'
    if (res.ratio != null) {
      if (res.ratio >= 2) return `equivale a ${formatRatio(res.ratio)} veces la mediana histórica (${formatStat(ref.p50)}${unit})`
      if (res.ratio > 1) return `es ${formatPct(res.diffPct)} mayor que la mediana histórica (${formatStat(ref.p50)}${unit})`
      return `es ${formatPct(Math.abs(res.diffPct as number))} menor que la mediana histórica (${formatStat(ref.p50)}${unit})`
    }
    const d = res.diffAbs as number
    return `está ${formatStat(Math.abs(d))}${unit} ${d > 0 ? 'sobre' : 'bajo'} la mediana histórica (${formatStat(ref.p50)}${unit})`
  })()
  const pctBelow = (rank.below / rank.n) * 100
  const pctAbove = (rank.above / rank.n) * 100

  if (v > ref.max) {
    res.status = 'new-max'
    s.push(`Este valor ${relation} y es el más alto registrado en la serie: supera el máximo anterior de ${formatStat(pmax!.v)}${unit} (${formatLongDay(pmax!.t)}).`)
  } else if (v < ref.min) {
    res.status = 'new-min'
    s.push(`Este valor ${relation} y es el más bajo registrado en la serie: está bajo el mínimo anterior de ${formatStat(pmin!.v)}${unit} (${formatLongDay(pmin!.t)}).`)
  } else if (v > ref.p95) {
    res.status = 'above'
    s.push(`Este valor ${relation} y supera al ${formatPct(pctBelow)} de las mediciones anteriores de esta estación, por lo que está sobre su comportamiento habitual.`)
  } else if (v < ref.p5) {
    res.status = 'below'
    s.push(`Este valor ${relation} y es inferior al ${formatPct(pctAbove)} de las mediciones anteriores de esta estación, por lo que está bajo su comportamiento habitual.`)
  } else if (v >= ref.p25 && v <= ref.p75) {
    res.status = 'central'
    s.push(`Este valor ${relation} y se encuentra en la zona central de su historial: la mitad de las mediciones anteriores estuvo entre ${formatStat(ref.p25)} y ${formatStat(ref.p75)}${unit}.`)
  } else {
    res.status = 'typical'
    s.push(`Este valor ${relation} y está dentro del rango habitual: el 90 % central de las mediciones anteriores estuvo entre ${formatStat(ref.p5)} y ${formatStat(ref.p95)}${unit}.`)
  }
  sampleSentence()
  return res
}
