'use client'

import { useMemo, useState } from 'react'
import { ChevronDown, RotateCcw, X } from 'lucide-react'
import { useQuery } from '@/lib/analysis/client'
import { paramDisplay } from '@/lib/analysis/params'
import {
  activeFilterCount,
  candidateParams,
  candidateStations,
  paramFraction,
  paramsWithData,
  resolveScope,
  unitLabel,
} from '@/lib/analysis/scope'
import { EMPTY_ANALYSIS_FILTERS, type AnalysisFilters, type AnalysisPeriod } from '@/lib/analysis/types'
import { dayFromIso, formatInt, formatShortDay, isoDay } from '@/lib/format'
import type { Meta, Summary } from '@/lib/types'
import { cn } from '@/lib/utils'
import { MultiSelect, type Option } from './multi-select'
import { ParamPicker } from './param-picker'
import { PlaceSearch } from './place-search'
import { usePlaceLabel } from './use-places'

type Props = {
  meta: Meta
  summary: Summary | undefined
  /** filtros tal como los eligió la persona (el lugar aún sin traducir a estaciones) */
  filters: AnalysisFilters
  /** filtros con el lugar ya traducido a estaciones; se usan para contar y acotar opciones */
  effective: AnalysisFilters
  onChange: (f: AnalysisFilters) => void
}

const PERIODS: { value: AnalysisPeriod; label: string }[] = [
  { value: '30d', label: '30 días' },
  { value: '1y', label: '1 año' },
  { value: '5y', label: '5 años' },
  { value: 'all', label: 'Histórico' },
  { value: 'custom', label: 'Personalizado' },
]
const PERIOD_LABEL: Record<string, string> = { '30d': 'Últimos 30 días', '1y': 'Último año', '5y': 'Últimos 5 años', '10y': 'Últimos 10 años' }

const dayIso = (d: number | null) => (d == null ? '' : isoDay(d * 864e5))

export function FilterBar({ meta, summary, filters, effective, onChange }: Props) {
  const [moreOpen, setMoreOpen] = useState(false)
  const set = (patch: Partial<AnalysisFilters>) => onChange({ ...filters, ...patch })
  const place = usePlaceLabel(meta, filters.place)

  const originOpts: Option[] = useMemo(() => meta.origins.map((o) => ({ value: o.id, label: o.label })), [meta])
  const bodyOpts: Option[] = useMemo(() => meta.bodies.map((b) => ({ value: b.id, label: b.id })), [meta])
  const fractionOpts: Option[] = useMemo(() => [...new Set(meta.params.map(paramFraction))].sort().map((v) => ({ value: v, label: v })), [meta])
  const unitOpts: Option[] = useMemo(
    () => [...new Set(meta.params.map((p) => unitLabel(p.unit)))].sort((a, b) => a.localeCompare(b, 'es')).map((v) => ({ value: v, label: v })),
    [meta],
  )
  const familyOpts: Option[] = useMemo(
    () => [...new Set(meta.params.map((p) => p.g))].sort((a, b) => a.localeCompare(b, 'es')).map((v) => ({ value: v, label: v })),
    [meta],
  )

  // Cascada: el lugar y los filtros técnicos acotan los parámetros; el parámetro acota los lugares.
  const stationIdx = useMemo(() => resolveScope(meta, effective, { allParams: true }).stations, [meta, effective])
  const availableParams = useMemo(() => {
    const withData = paramsWithData(summary, meta, stationIdx)
    const allowed = new Set(candidateParams(meta, { ...effective, param: null }))
    if (!withData) return null
    return new Set([...withData].filter((p) => allowed.has(p)))
  }, [summary, meta, stationIdx, effective])
  const allowedStations = useMemo(() => {
    if (filters.param == null || !summary) return null
    const set = new Set<string>()
    for (const i of candidateStations(meta, { ...filters, stations: [] })) {
      const s = meta.stations[i]
      if (summary[s.id]?.some((e) => e[0] === filters.param)) set.add(s.id)
    }
    return set
  }, [meta, summary, filters])

  const scope = useMemo(() => resolveScope(meta, effective), [meta, effective])
  const { data: count, isValidating } = useQuery('count', scope, 'count')
  const n = activeFilterCount(filters)

  const stationName = useMemo(() => new Map(meta.stations.map((s) => [s.id, s.n])), [meta])
  const originName = useMemo(() => new Map(meta.origins.map((o) => [o.id, o.label])), [meta])
  const chips: { key: string; label: string; remove: () => void }[] = [
    ...(filters.place ? [{ key: 'lugar', label: place?.label ?? 'Lugar', remove: () => set({ place: null }) }] : []),
    ...filters.stations.map((s) => ({ key: `s-${s}`, label: stationName.get(s) ?? s, remove: () => set({ stations: filters.stations.filter((x) => x !== s) }) })),
    ...(filters.param != null ? [{ key: 'p', label: paramDisplay(meta.params[filters.param]).title, remove: () => set({ param: null }) }] : []),
    ...(filters.period !== 'all'
      ? [
          {
            key: 'per',
            label:
              filters.period === 'custom'
                ? `${filters.from != null ? formatShortDay(filters.from) : 'inicio'} – ${filters.to != null ? formatShortDay(filters.to) : 'hoy'}`
                : (PERIOD_LABEL[filters.period] ?? filters.period),
            remove: () => set({ period: 'all', from: null, to: null }),
          },
        ]
      : []),
    ...filters.origins.map((o) => ({ key: `o-${o}`, label: originName.get(o) ?? o, remove: () => set({ origins: filters.origins.filter((x) => x !== o) }) })),
    ...filters.bodies.map((b) => ({ key: `b-${b}`, label: b, remove: () => set({ bodies: filters.bodies.filter((x) => x !== b) }) })),
    ...filters.fractions.map((v) => ({ key: `f-${v}`, label: `Fracción ${v}`, remove: () => set({ fractions: filters.fractions.filter((x) => x !== v) }) })),
    ...filters.units.map((v) => ({ key: `u-${v}`, label: v, remove: () => set({ units: filters.units.filter((x) => x !== v) }) })),
    ...filters.families.map((v) => ({ key: `g-${v}`, label: v, remove: () => set({ families: filters.families.filter((x) => x !== v) }) })),
  ]
  const moreCount = filters.origins.length + filters.bodies.length + filters.fractions.length + filters.units.length + filters.families.length

  return (
    <div className="flex flex-col gap-3">
      <div className="grid grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-[minmax(0,1.3fr)_minmax(0,1fr)_auto]">
        <PlaceSearch meta={meta} value={filters.place} onChange={(place) => set({ place, stations: [] })} allowedStations={allowedStations} />
        <ParamPicker meta={meta} value={filters.param} onChange={(param) => set({ param })} available={availableParams} />
        <div className="flex min-w-0 flex-col gap-1 md:col-span-2 xl:col-span-1">
          <span className="text-xs font-medium text-muted-foreground" id="period-label">
            ¿Qué período?
          </span>
          <div role="radiogroup" aria-labelledby="period-label" className="inline-flex h-10 max-w-full overflow-x-auto rounded-md border border-input bg-card p-0.5">
            {PERIODS.map((p) => (
              <button
                key={p.value}
                type="button"
                role="radio"
                aria-checked={filters.period === p.value}
                onClick={() => set({ period: p.value, ...(p.value === 'custom' ? {} : { from: null, to: null }) })}
                className={cn(
                  'h-full whitespace-nowrap rounded px-2.5 text-sm font-medium focus-visible:outline-2 focus-visible:outline-ring',
                  filters.period === p.value ? 'bg-primary text-primary-foreground' : 'hover:bg-accent',
                )}
              >
                {p.label}
              </button>
            ))}
          </div>
        </div>
      </div>

      {filters.period === 'custom' && (
        <div className="flex flex-wrap gap-3">
          <label className="flex flex-col gap-1 text-xs font-medium text-muted-foreground">
            Desde
            <input
              type="date"
              value={dayIso(filters.from)}
              onChange={(e) => set({ from: dayFromIso(e.target.value) })}
              className="h-9 rounded-md border border-input bg-card px-2 text-sm text-foreground"
            />
          </label>
          <label className="flex flex-col gap-1 text-xs font-medium text-muted-foreground">
            Hasta
            <input
              type="date"
              value={dayIso(filters.to)}
              onChange={(e) => set({ to: dayFromIso(e.target.value) })}
              className="h-9 rounded-md border border-input bg-card px-2 text-sm text-foreground"
            />
          </label>
        </div>
      )}

      <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
        <button
          type="button"
          onClick={() => setMoreOpen((o) => !o)}
          aria-expanded={moreOpen}
          className="flex items-center gap-1 text-sm font-medium text-primary hover:underline"
        >
          <ChevronDown className={cn('size-4 transition-transform', moreOpen && 'rotate-180')} aria-hidden />
          Más filtros{moreCount ? ` (${moreCount})` : ''}
        </button>
        {chips.length > 0 && (
          <ul className="flex flex-wrap gap-1.5" aria-label="Filtros aplicados">
            {chips.map((c) => (
              <li key={c.key}>
                <button
                  type="button"
                  onClick={c.remove}
                  aria-label={`Quitar filtro ${c.label}`}
                  className="flex h-7 max-w-[260px] items-center gap-1 rounded-full border border-primary/30 bg-secondary px-2.5 text-xs text-secondary-foreground hover:bg-accent"
                >
                  <span className="truncate">{c.label}</span>
                  <X className="size-3 shrink-0" aria-hidden />
                </button>
              </li>
            ))}
          </ul>
        )}
        {n > 0 && (
          <button
            type="button"
            onClick={() => onChange(EMPTY_ANALYSIS_FILTERS)}
            className="flex items-center gap-1 text-xs text-muted-foreground hover:text-foreground hover:underline"
          >
            <RotateCcw className="size-3" aria-hidden />
            Restablecer
          </button>
        )}
        <p className="text-xs text-muted-foreground sm:ml-auto" aria-live="polite">
          {count ? (
            <>
              <strong className="font-semibold text-foreground">{formatInt(count.records)}</strong> mediciones · {formatInt(count.stations)} estaciones
              {isValidating && <span className="sr-only"> actualizando</span>}
            </>
          ) : (
            'Contando registros…'
          )}
        </p>
      </div>

      {moreOpen && (
        <div className="grid grid-cols-1 gap-3 rounded-md border bg-background p-3 sm:grid-cols-2 lg:grid-cols-5">
          <MultiSelect label="Organismo informante" options={originOpts} value={filters.origins} onChange={(origins) => set({ origins })} />
          <MultiSelect label="Tipo de punto de monitoreo" options={bodyOpts} value={filters.bodies} onChange={(bodies) => set({ bodies })} />
          <MultiSelect label="Fracción" options={fractionOpts} value={filters.fractions} onChange={(fractions) => set({ fractions, param: null })} />
          <MultiSelect label="Unidad de medida" options={unitOpts} value={filters.units} onChange={(units) => set({ units, param: null })} />
          <MultiSelect label="Familia de parámetros" options={familyOpts} value={filters.families} onChange={(families) => set({ families, param: null })} />
          <p className="text-xs leading-relaxed text-muted-foreground sm:col-span-2 lg:col-span-5">
            El período filtra las fechas de las mediciones analizadas; es independiente del filtro de antigüedad de estaciones del mapa.
          </p>
        </div>
      )}
    </div>
  )
}
