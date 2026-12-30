import { referenceDay } from '../data'
import { fractionOf, scaleKind } from '../stats/series'
import type { Meta, ParamMeta, Summary } from '../types'
import { EMPTY_ANALYSIS_FILTERS, type AnalysisFilters, type AnalysisPeriod, type AnalysisTab, type Scope } from './types'

/** Límites "abiertos" serializables (JSON no admite Infinity). */
export const OPEN_FROM = -1e7
export const OPEN_TO = 1e7

export const ANALYSIS_PERIODS: { value: AnalysisPeriod; label: string; days: number | null }[] = [
  { value: '30d', label: '30 días', days: 30 },
  { value: '1y', label: '1 año', days: 365 },
  { value: '5y', label: '5 años', days: Math.round(5 * 365.25) },
  { value: '10y', label: '10 años', days: Math.round(10 * 365.25) },
  { value: 'all', label: 'Histórico', days: null },
]

/** Ventana semiabierta [from, to) en días. Las fechas "hasta" se incluyen completas. */
export function analysisWindow(meta: Meta, f: Pick<AnalysisFilters, 'period' | 'from' | 'to'>) {
  if (f.period === 'custom') {
    return { from: f.from ?? OPEN_FROM, to: f.to != null ? f.to + 1 : OPEN_TO }
  }
  const days = ANALYSIS_PERIODS.find((p) => p.value === f.period)?.days
  if (!days) return { from: OPEN_FROM, to: OPEN_TO }
  const ref = referenceDay(meta) + 1
  return { from: ref - days, to: OPEN_TO }
}

export const paramFraction = (p: ParamMeta) => fractionOf(p.name)
export const paramKind = (p: ParamMeta) => scaleKind(p.name, p.unit)
export const unitLabel = (u: string) => u || 'Sin unidad'

export function stationIndex(meta: Meta) {
  const m = new Map<string, number>()
  meta.stations.forEach((s, i) => m.set(s.id, i))
  return m
}

/** Estaciones que cumplen organismo y tipo de punto (sin considerar la selección explícita). */
export function candidateStations(meta: Meta, f: AnalysisFilters) {
  const out: number[] = []
  meta.stations.forEach((s, i) => {
    if (f.origins.length && !f.origins.includes(s.o)) return
    if (f.bodies.length && !f.bodies.includes(s.b)) return
    out.push(i)
  })
  return out
}

export function scopeStations(meta: Meta, f: AnalysisFilters) {
  if (f.stations.length) {
    const idx = stationIndex(meta)
    return f.stations.map((id) => idx.get(id)).filter((x): x is number => x != null)
  }
  return candidateStations(meta, f)
}

/** Parámetros compatibles con los filtros de fracción, unidad y familia. */
export function candidateParams(meta: Meta, f: AnalysisFilters, opts: { numericOnly?: boolean } = {}) {
  return meta.params
    .filter(
      (p) =>
        (!opts.numericOnly || p.q === 0) &&
        (!f.fractions.length || f.fractions.includes(paramFraction(p))) &&
        (!f.units.length || f.units.includes(unitLabel(p.unit))) &&
        (!f.families.length || f.families.includes(p.g)),
    )
    .map((p) => p.i)
}

export function resolveScope(meta: Meta, f: AnalysisFilters, opts: { allParams?: boolean } = {}): Scope {
  const w = analysisWindow(meta, f)
  const params = f.param != null && !opts.allParams ? [f.param] : candidateParams(meta, f)
  return { stations: scopeStations(meta, f), params, from: w.from, to: w.to }
}

/** Parámetros con datos en alguna de las estaciones indicadas (cascada estación → parámetro). */
export function paramsWithData(summary: Summary | undefined, meta: Meta, stations: number[]) {
  if (!summary) return null
  const set = new Set<number>()
  for (const i of stations) for (const e of summary[meta.stations[i].id] ?? []) set.add(e[0])
  return set
}

export function activeFilterCount(f: AnalysisFilters) {
  return (
    f.origins.length +
    f.bodies.length +
    (f.place ? 1 : 0) +
    f.stations.length +
    (f.param != null ? 1 : 0) +
    (f.period !== 'all' ? 1 : 0) +
    f.fractions.length +
    f.units.length +
    f.families.length
  )
}

/* ---------- Estado compartible por URL ---------- */

export type ViewState = {
  view: 'mapa' | 'analisis'
  tab: AnalysisTab
  filters: AnalysisFilters
  compare: string[]
}

/** Los enlaces compartidos antes del rediseño usaban `resumen` y `calor`. */
const TAB_ALIASES: Record<string, AnalysisTab> = {
  consulta: 'consulta',
  resumen: 'consulta',
  comparar: 'comparar',
  avanzado: 'avanzado',
  calor: 'avanzado',
}
const PERIODS: AnalysisPeriod[] = ['all', '30d', '1y', '5y', '10y', 'custom']
const list = (v: string | null) => (v ? v.split(',').filter(Boolean) : [])
const num = (v: string | null) => (v != null && v !== '' && Number.isFinite(Number(v)) ? Number(v) : null)

export function parseViewState(search: string): ViewState {
  const q = new URLSearchParams(search)
  const tab = TAB_ALIASES[q.get('tab') ?? ''] ?? 'consulta'
  const period = q.get('per') as AnalysisPeriod
  const legacyStations = list(q.get('est'))
  const place = q.get('lugar') || (legacyStations.length === 1 ? `est:${legacyStations[0]}` : null)
  return {
    view: q.get('vista') === 'analisis' ? 'analisis' : 'mapa',
    tab,
    compare: list(q.get('cmp')),
    filters: {
      ...EMPTY_ANALYSIS_FILTERS,
      origins: list(q.get('org')),
      bodies: list(q.get('tipo')),
      place,
      stations: q.get('lugar') || legacyStations.length === 1 ? [] : legacyStations,
      param: num(q.get('par')),
      period: PERIODS.includes(period) ? period : 'all',
      from: num(q.get('desde')),
      to: num(q.get('hasta')),
      fractions: list(q.get('frac')),
      units: list(q.get('uni')),
      families: list(q.get('fam')),
    },
  }
}

export function serializeViewState(s: ViewState) {
  const q = new URLSearchParams()
  if (s.view === 'analisis') {
    q.set('vista', 'analisis')
    if (s.tab !== 'consulta') q.set('tab', s.tab)
  }
  const f = s.filters
  if (f.origins.length) q.set('org', f.origins.join(','))
  if (f.bodies.length) q.set('tipo', f.bodies.join(','))
  if (f.place) q.set('lugar', f.place)
  if (f.stations.length) q.set('est', f.stations.join(','))
  if (f.param != null) q.set('par', String(f.param))
  if (f.period !== 'all') q.set('per', f.period)
  if (f.period === 'custom' && f.from != null) q.set('desde', String(f.from))
  if (f.period === 'custom' && f.to != null) q.set('hasta', String(f.to))
  if (f.fractions.length) q.set('frac', f.fractions.join(','))
  if (f.units.length) q.set('uni', f.units.join(','))
  if (f.families.length) q.set('fam', f.families.join(','))
  if (s.compare.length) q.set('cmp', s.compare.join(','))
  const str = q.toString()
  return str ? `?${str}` : ''
}
