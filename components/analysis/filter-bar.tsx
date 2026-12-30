'use client'

import { useMemo, useState } from 'react'
import { ChevronDown, RotateCcw, SlidersHorizontal, X } from 'lucide-react'
import { useQuery } from '@/lib/analysis/client'
import {
  ANALYSIS_PERIODS,
  activeFilterCount,
  candidateParams,
  candidateStations,
  paramFraction,
  paramsWithData,
  resolveScope,
  unitLabel,
} from '@/lib/analysis/scope'
import { EMPTY_ANALYSIS_FILTERS, type AnalysisFilters } from '@/lib/analysis/types'
import { dayFromIso, formatInt, formatShortDay, isoDay } from '@/lib/format'
import type { Meta, Summary } from '@/lib/types'
import { cn } from '@/lib/utils'
import { MultiSelect, type Option } from './multi-select'

type Props = {
  meta: Meta
  summary: Summary | undefined
  filters: AnalysisFilters
  onChange: (f: AnalysisFilters) => void
}

const dayIso = (d: number | null) => (d == null ? '' : isoDay(d * 864e5))

export function FilterBar({ meta, summary, filters, onChange }: Props) {
  const [moreOpen, setMoreOpen] = useState(false)
  const [mobileOpen, setMobileOpen] = useState(false)
  const set = (patch: Partial<AnalysisFilters>) => onChange({ ...filters, ...patch })

  const originOpts: Option[] = useMemo(() => meta.origins.map((o) => ({ value: o.id, label: o.label })), [meta])
  const bodyOpts: Option[] = useMemo(() => meta.bodies.map((b) => ({ value: b.id, label: b.id })), [meta])

  const stationOpts: Option[] = useMemo(() => {
    const idx = candidateStations(meta, { ...filters, stations: [] })
    return idx
      .map((i) => meta.stations[i])
      .sort((a, b) => a.n.localeCompare(b.n, 'es'))
      .map((s) => ({ value: s.id, label: s.n, hint: `${s.id} · ${s.b}${s.loc ? '' : ' · sin coordenadas'}` }))
  }, [meta, filters])

  const stationIdx = useMemo(() => resolveScope(meta, filters).stations, [meta, filters])
  const withData = useMemo(() => paramsWithData(summary, meta, stationIdx), [summary, meta, stationIdx])
  const paramOpts: Option[] = useMemo(() => {
    const allowed = new Set(candidateParams(meta, { ...filters, param: null }))
    return meta.params
      .filter((p) => allowed.has(p.i) && (!withData || withData.has(p.i)))
      .sort((a, b) => a.label.localeCompare(b.label, 'es'))
      .map((p) => ({ value: String(p.i), label: p.label, hint: `${unitLabel(p.unit)} · ${p.g}${p.q ? ' · cualitativo' : ''}` }))
  }, [meta, filters, withData])

  const fractionOpts: Option[] = useMemo(
    () => [...new Set(meta.params.map(paramFraction))].sort().map((v) => ({ value: v, label: v })),
    [meta],
  )
  const unitOpts: Option[] = useMemo(
    () => [...new Set(meta.params.map((p) => unitLabel(p.unit)))].sort((a, b) => a.localeCompare(b, 'es')).map((v) => ({ value: v, label: v })),
    [meta],
  )
  const familyOpts: Option[] = useMemo(
    () => [...new Set(meta.params.map((p) => p.g))].sort((a, b) => a.localeCompare(b, 'es')).map((v) => ({ value: v, label: v })),
    [meta],
  )

  const scope = useMemo(() => resolveScope(meta, filters), [meta, filters])
  const { data: count, isValidating } = useQuery('count', scope, 'count')
  const n = activeFilterCount(filters)

  const stationName = useMemo(() => new Map(meta.stations.map((s) => [s.id, s.n])), [meta])
  const originName = useMemo(() => new Map(meta.origins.map((o) => [o.id, o.label])), [meta])
  const chips: { key: string; label: string; remove: () => void }[] = [
    ...filters.origins.map((o) => ({ key: `o-${o}`, label: originName.get(o) ?? o, remove: () => set({ origins: filters.origins.filter((x) => x !== o) }) })),
    ...filters.bodies.map((b) => ({ key: `b-${b}`, label: b, remove: () => set({ bodies: filters.bodies.filter((x) => x !== b) }) })),
    ...filters.stations.map((s) => ({ key: `s-${s}`, label: stationName.get(s) ?? s, remove: () => set({ stations: filters.stations.filter((x) => x !== s) }) })),
    ...(filters.param != null ? [{ key: 'p', label: meta.params[filters.param]?.label ?? '?', remove: () => set({ param: null }) }] : []),
    ...(filters.period !== 'all'
      ? [
          {
            key: 'per',
            label:
              filters.period === 'custom'
                ? `${filters.from != null ? formatShortDay(filters.from) : 'inicio'} – ${filters.to != null ? formatShortDay(filters.to) : 'hoy'}`
                : `Últimos ${ANALYSIS_PERIODS.find((p) => p.value === filters.period)?.label}`,
            remove: () => set({ period: 'all', from: null, to: null }),
          },
        ]
      : []),
    ...filters.fractions.map((v) => ({ key: `f-${v}`, label: `Fracción ${v}`, remove: () => set({ fractions: filters.fractions.filter((x) => x !== v) }) })),
    ...filters.units.map((v) => ({ key: `u-${v}`, label: v, remove: () => set({ units: filters.units.filter((x) => x !== v) }) })),
    ...filters.families.map((v) => ({ key: `g-${v}`, label: v, remove: () => set({ families: filters.families.filter((x) => x !== v) }) })),
  ]

  const counter = (
    <p className="text-xs text-muted-foreground" aria-live="polite">
      {count ? (
        <>
          <strong className="font-semibold text-foreground">{formatInt(count.records)}</strong> mediciones ·{' '}
          {formatInt(count.stations)} estaciones · {formatInt(count.series)} series
          {isValidating && <span className="sr-only"> actualizando</span>}
        </>
      ) : (
        'Contando registros…'
      )}
    </p>
  )

  return (
    <div className="border-b bg-card">
      <div className="mx-auto max-w-[1800px] px-4 py-3">
        <div className="flex items-center justify-between gap-2 md:hidden">
          <button
            type="button"
            onClick={() => setMobileOpen((o) => !o)}
            aria-expanded={mobileOpen}
            className="flex h-9 items-center gap-2 rounded-md border border-input px-3 text-sm font-medium"
          >
            <SlidersHorizontal className="size-4" aria-hidden />
            Filtros{n ? ` (${n})` : ''}
          </button>
          {counter}
        </div>

        <div className={cn('flex-col gap-3 md:flex', mobileOpen ? 'mt-3 flex' : 'hidden')}>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-[repeat(4,minmax(0,1fr))_auto]">
            <MultiSelect label="Organismo informante" options={originOpts} value={filters.origins} onChange={(origins) => set({ origins, stations: [] })} />
            <MultiSelect label="Tipo de punto" options={bodyOpts} value={filters.bodies} onChange={(bodies) => set({ bodies, stations: [] })} />
            <MultiSelect
              label="Estación de monitoreo"
              options={stationOpts}
              value={filters.stations}
              onChange={(stations) => set({ stations })}
              placeholder="Todas"
            />
            <MultiSelect
              label="Parámetro"
              single
              options={paramOpts}
              value={filters.param != null ? [String(filters.param)] : []}
              onChange={(v) => set({ param: v.length ? Number(v[0]) : null })}
            />
            <div className="flex min-w-0 flex-col gap-1">
              <span className="text-xs font-medium text-muted-foreground" id="period-label">
                Período de mediciones
              </span>
              <div role="radiogroup" aria-labelledby="period-label" className="inline-flex h-9 flex-wrap rounded-md border border-input bg-card p-0.5">
                {ANALYSIS_PERIODS.map((p) => (
                  <button
                    key={p.value}
                    type="button"
                    role="radio"
                    aria-checked={filters.period === p.value}
                    onClick={() => set({ period: p.value, from: null, to: null })}
                    className={cn(
                      'h-full rounded px-2 text-xs font-medium whitespace-nowrap focus-visible:outline-2 focus-visible:outline-ring',
                      filters.period === p.value ? 'bg-primary text-primary-foreground' : 'hover:bg-accent',
                    )}
                  >
                    {p.label}
                  </button>
                ))}
              </div>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
            <button
              type="button"
              onClick={() => setMoreOpen((o) => !o)}
              aria-expanded={moreOpen}
              className="flex items-center gap-1 text-xs font-medium text-primary hover:underline"
            >
              <ChevronDown className={cn('size-3.5 transition-transform', moreOpen && 'rotate-180')} aria-hidden />
              Más filtros
            </button>
            {chips.length > 0 && (
              <ul className="flex flex-wrap gap-1.5" aria-label="Filtros aplicados">
                {chips.map((c) => (
                  <li key={c.key}>
                    <button
                      type="button"
                      onClick={c.remove}
                      aria-label={`Quitar filtro ${c.label}`}
                      className="flex h-6 max-w-[240px] items-center gap-1 rounded-full border border-primary/30 bg-secondary px-2 text-xs text-secondary-foreground hover:bg-accent"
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
            <div className="ml-auto hidden md:block">{counter}</div>
          </div>

          {moreOpen && (
            <div className="grid grid-cols-1 gap-3 rounded-md border bg-background p-3 sm:grid-cols-2 lg:grid-cols-5">
              <MultiSelect label="Fracción" options={fractionOpts} value={filters.fractions} onChange={(fractions) => set({ fractions, param: null })} />
              <MultiSelect label="Unidad de medida" options={unitOpts} value={filters.units} onChange={(units) => set({ units, param: null })} />
              <MultiSelect label="Familia de parámetros" options={familyOpts} value={filters.families} onChange={(families) => set({ families, param: null })} />
              <label className="flex flex-col gap-1 text-xs font-medium text-muted-foreground">
                Fecha desde
                <input
                  type="date"
                  value={filters.period === 'custom' ? dayIso(filters.from) : ''}
                  onChange={(e) => set({ period: 'custom', from: dayFromIso(e.target.value) })}
                  className="h-9 rounded-md border border-input bg-card px-2 text-sm text-foreground"
                />
              </label>
              <label className="flex flex-col gap-1 text-xs font-medium text-muted-foreground">
                Fecha hasta
                <input
                  type="date"
                  value={filters.period === 'custom' ? dayIso(filters.to) : ''}
                  onChange={(e) => set({ period: 'custom', to: dayFromIso(e.target.value) })}
                  className="h-9 rounded-md border border-input bg-card px-2 text-sm text-foreground"
                />
              </label>
              <p className="text-xs leading-relaxed text-muted-foreground sm:col-span-2 lg:col-span-5">
                El período filtra las fechas de las mediciones analizadas; es independiente del filtro de antigüedad de estaciones del
                mapa. La fuente no informa región, comuna ni cuenca por estación, por lo que esos filtros no están disponibles.
              </p>
            </div>
          )}
        </div>
      </div>
    </div>
  )
}
