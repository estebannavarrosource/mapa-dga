import type { Filters, Meta, Period, Station, Summary } from './types'
import { todayDay } from './format'

export const fetcher = <T,>(url: string): Promise<T> =>
  fetch(url).then((r) => {
    if (!r.ok) throw new Error(`No se pudo cargar ${url}`)
    return r.json() as Promise<T>
  })

export const PERIODS: { value: Period; label: string; years: number | null }[] = [
  { value: 'all', label: 'Todo', years: null },
  { value: '10y', label: '10 años', years: 10 },
  { value: '5y', label: '5 años', years: 5 },
  { value: '1y', label: '1 año', years: 1 },
]

export const DEFAULT_FILTERS: Filters = { period: 'all', origin: 'all', param: null }

/** Último día con datos que no sea posterior a hoy */
export function referenceDay(meta: Meta) {
  return Math.min(meta.range.max, todayDay())
}

export function periodCutoff(period: Period, ref: number) {
  const years = PERIODS.find((p) => p.value === period)?.years
  return years ? Math.floor(ref - years * 365.25) : -Infinity
}

export function applyFilters(meta: Meta, summary: Summary | undefined, filters: Filters) {
  const cutoff = periodCutoff(filters.period, referenceDay(meta))
  return meta.stations.filter((s) => {
    if (filters.origin !== 'all' && s.o !== filters.origin) return false
    if (filters.param == null) return cutoff === -Infinity || s.l >= cutoff
    if (!summary) return true
    const entry = summary[s.id]?.find((e) => e[0] === filters.param)
    return Boolean(entry) && entry![3] >= cutoff
  })
}

export const isFiltered = (f: Filters) =>
  f.period !== 'all' || f.origin !== 'all' || f.param != null

export const BODY_COLORS: Record<string, string> = {
  'Río o quebrada': '#0f69c4',
  Acuífero: '#0d9488',
  'Lago o laguna': '#0ea5e9',
  Infraestructura: '#475569',
  Otro: '#94a3b8',
  'Sin clasificar': '#94a3b8',
}

export const BODY_DESCRIPTIONS: Record<string, string> = {
  'Río o quebrada': 'Agua superficial que corre',
  Acuífero: 'Agua subterránea (pozos, norias)',
  'Lago o laguna': 'Agua superficial estancada',
  Infraestructura: 'Cámaras, drenes, piscinas u obras',
  Otro: 'Otro tipo de punto',
  'Sin clasificar': 'Sin tipo informado',
}

export function stationSort(a: Station, b: Station) {
  return b.l - a.l || a.n.localeCompare(b.n, 'es')
}
