'use client'

import { useMemo, useState } from 'react'
import useSWR from 'swr'
import { ArrowLeft, ChartColumn, Check, Download, MapPinOff, Plus, TriangleAlert } from 'lucide-react'
import { BODY_COLORS, fetcher, periodCutoff, referenceDay } from '@/lib/data'
import { download, slug, stationDataCsv } from '@/lib/csv'
import { formatDateTime, formatDay, formatInt, formatNumber, formatReading } from '@/lib/format'
import { paramDescription } from '@/lib/param-info'
import type { Filters, History, Meta, Station, Summary } from '@/lib/types'
import { TimeChart } from './time-chart'
import { AllStats } from './all-stats'
import { Skeleton } from '@/components/ui/skeleton'

type View = 'one' | 'all'

type Props = {
  meta: Meta
  summary: Summary | undefined
  station: Station
  filters: Filters
  onBack: () => void
  /** abre el análisis estadístico con esta estación y el parámetro visible */
  onAnalyze?: (paramIdx: number | null) => void
  onCompare?: () => void
  inComparison?: boolean
}

function pickDefault(meta: Meta, entries: [number, number, number, number][], preferred: number | null) {
  if (preferred != null && entries.some((e) => e[0] === preferred)) return preferred
  const phIdx = meta.params.find((p) => /^potencial de hidr/i.test(p.name) || /^ph$/i.test(p.name))?.i
  if (phIdx != null && entries.some((e) => e[0] === phIdx)) return phIdx
  return [...entries].sort((a, b) => b[1] - a[1])[0]?.[0] ?? null
}

export function StationDetail({ meta, summary, station, filters, onBack, onAnalyze, onCompare, inComparison }: Props) {
  const entries = summary?.[station.id] ?? []
  const { data: history, error, isLoading } = useSWR<History>(`/data/h/${station.id}.json`, fetcher, {
    revalidateOnFocus: false,
  })
  const [chosen, setChosen] = useState<number | null>(null)
  const [view, setView] = useState<View>('one')
  const paramIdx = chosen != null && entries.some((e) => e[0] === chosen) ? chosen : pickDefault(meta, entries, filters.param)
  const param = paramIdx != null ? meta.params[paramIdx] : null
  const originLabel = meta.origins.find((o) => o.id === station.o)?.label ?? station.o

  const cutoff = periodCutoff(filters.period, referenceDay(meta))
  const series = useMemo(() => {
    const p = history?.p.find((x) => x.k === paramIdx)
    return (p?.r ?? []).filter((r) => r[0] >= cutoff)
  }, [history, paramIdx, cutoff])

  const grouped = useMemo(() => {
    const map = new Map<string, [number, number, number, number][]>()
    for (const e of entries) {
      const p = meta.params[e[0]]
      if (!map.has(p.g)) map.set(p.g, [])
      map.get(p.g)!.push(e)
    }
    return [...map.entries()]
  }, [entries, meta.params])

  const numeric = series.filter((r) => r[1] != null)
  const values = numeric.map((r) => r[1] as number)
  const latest = series.length ? series[series.length - 1] : null
  const description = param ? paramDescription(param.name) : null
  const recent = [...series].reverse().slice(0, 12)
  const color = BODY_COLORS[station.b] ?? '#94a3b8'

  const exportCsv = () => {
    if (!history) return
    const only = view === 'one' ? paramIdx : null
    const suffix = only != null && param ? '-' + slug(param.label) : '-todos-los-parametros'
    download(`${slug(station.n)}${suffix}.csv`, stationDataCsv(meta, station, history, only, cutoff))
  }

  const selectFromAll = (idx: number) => {
    setChosen(idx)
    setView('one')
  }

  return (
    <article className="flex min-h-0 flex-1 flex-col" aria-labelledby="station-title">
      <div className="space-y-3 border-b p-4">
        <button
          type="button"
          onClick={onBack}
          className="-ml-1 flex h-8 items-center gap-1.5 rounded-md px-1.5 text-sm font-medium text-primary hover:bg-accent"
        >
          <ArrowLeft className="size-4" aria-hidden />
          Volver al mapa
        </button>
        <div>
          <h2 id="station-title" className="text-lg font-semibold leading-snug text-balance">
            {station.n}
          </h2>
          <p className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-sm text-muted-foreground">
            <span className="inline-flex items-center gap-1.5">
              <span className="size-2.5 rounded-full" style={{ background: color }} aria-hidden />
              {station.b}
            </span>
            <span aria-hidden>·</span>
            <span>{originLabel}</span>
          </p>
          <p className="mt-1 text-xs text-muted-foreground">
            {formatInt(station.r)} mediciones · {formatDay(station.f)} a {formatDay(station.l)}
          </p>
        </div>
        {(onAnalyze || onCompare) && entries.length > 0 && (
          <div className="grid grid-cols-2 gap-2">
            {onAnalyze && (
              <button
                type="button"
                onClick={() => onAnalyze(paramIdx)}
                className="flex h-9 items-center justify-center gap-1.5 rounded-lg bg-primary px-2 text-sm font-medium text-primary-foreground hover:bg-primary/90 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
              >
                <ChartColumn className="size-4" aria-hidden />
                Analizar estación
              </button>
            )}
            {onCompare && (
              <button
                type="button"
                onClick={onCompare}
                aria-pressed={inComparison}
                className="flex h-9 items-center justify-center gap-1.5 rounded-lg border border-input bg-card px-2 text-sm font-medium hover:bg-accent focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring aria-pressed:border-primary aria-pressed:text-primary"
              >
                {inComparison ? <Check className="size-4" aria-hidden /> : <Plus className="size-4" aria-hidden />}
                {inComparison ? 'En comparación' : 'Agregar a comparación'}
              </button>
            )}
          </div>
        )}
        {!station.loc && (
          <p className="flex items-start gap-2 rounded-md bg-muted px-3 py-2 text-xs text-muted-foreground">
            <MapPinOff className="mt-0.5 size-4 shrink-0" aria-hidden />
            Esta estación no tiene una ubicación válida en el reporte, por eso no aparece en el mapa.
          </p>
        )}
        {station.m && station.m > 1 && (
          <p className="flex items-start gap-2 rounded-md bg-muted px-3 py-2 text-xs text-muted-foreground">
            <TriangleAlert className="mt-0.5 size-4 shrink-0" aria-hidden />
            Fue reportada con {station.m} ubicaciones distintas; se muestra la más frecuente.
          </p>
        )}
      </div>

      <div className="min-h-0 flex-1 space-y-4 overflow-y-auto p-4">
        {entries.length === 0 ? (
          <p className="rounded-lg border border-dashed p-4 text-sm text-muted-foreground">
            Esta estación no tiene mediciones registradas.
          </p>
        ) : (
          <>
            <div role="tablist" aria-label="Qué mostrar de esta estación" className="grid grid-cols-2 gap-1 rounded-lg bg-muted p-1">
              {(
                [
                  ['one', 'Un parámetro'],
                  ['all', `Todos (${entries.length})`],
                ] as [View, string][]
              ).map(([id, text]) => (
                <button
                  key={id}
                  type="button"
                  role="tab"
                  aria-selected={view === id}
                  onClick={() => setView(id)}
                  className={`h-8 rounded-md text-sm font-medium transition-colors focus-visible:outline-none focus-visible:ring-3 focus-visible:ring-ring/30 ${
                    view === id ? 'bg-card text-primary shadow-sm' : 'text-muted-foreground hover:text-foreground'
                  }`}
                >
                  {text}
                </button>
              ))}
            </div>

            {view === 'all' &&
              (error ? (
                <p className="text-sm text-destructive">No se pudo cargar el historial de esta estación.</p>
              ) : isLoading || !history ? (
                <div className="space-y-2">
                  <Skeleton className="h-28 w-full" />
                  <Skeleton className="h-28 w-full" />
                  <Skeleton className="h-28 w-full" />
                </div>
              ) : (
                <AllStats
                  meta={meta}
                  history={history}
                  cutoff={cutoff}
                  paramIds={entries.map((e) => e[0])}
                  onSelect={selectFromAll}
                />
              ))}

            {view === 'one' && (
            <>
            <div>
              <label htmlFor="detail-param" className="mb-1.5 block text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                Parámetro
              </label>
              <select
                id="detail-param"
                value={paramIdx ?? ''}
                onChange={(e) => setChosen(Number(e.target.value))}
                className="h-10 w-full rounded-lg border border-input bg-card px-3 text-sm outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/30"
              >
                {grouped.map(([group, list]) => (
                  <optgroup key={group} label={group}>
                    {list.map((e) => (
                      <option key={e[0]} value={e[0]}>
                        {meta.params[e[0]].label} · {formatInt(e[1])} med.
                      </option>
                    ))}
                  </optgroup>
                ))}
              </select>
              {description && <p className="mt-2 text-sm leading-relaxed text-muted-foreground">{description}</p>}
            </div>

            {param && (
              <section aria-label="Resumen" className="grid grid-cols-3 gap-2">
                <Stat label="Última" value={latest ? formatReading(latest[1], latest[2], latest[3]) : '—'} unit={param.unit} sub={latest ? formatDay(Math.floor(latest[0])) : undefined} />
                <Stat label="Mínimo" value={values.length ? formatNumber(Math.min(...values)) : '—'} unit={param.unit} />
                <Stat label="Máximo" value={values.length ? formatNumber(Math.max(...values)) : '—'} unit={param.unit} />
              </section>
            )}

            {param && (
              <section aria-label="Evolución en el tiempo">
                <h3 className="mb-1 text-sm font-semibold">
                  {param.label}
                  {param.unit && <span className="font-normal text-muted-foreground"> ({param.unit})</span>}
                </h3>
                {error ? (
                  <p className="text-sm text-destructive">No se pudo cargar el historial de esta estación.</p>
                ) : isLoading ? (
                  <Skeleton className="h-[220px] w-full" />
                ) : (
                  <TimeChart rows={series} unit={param.unit} label={param.label} />
                )}
                {numeric.some((r) => r[2]) && (
                  <p className="mt-1 text-xs text-muted-foreground">Círculo vacío: el laboratorio informó “menor a” o “mayor a” ese valor.</p>
                )}
              </section>
            )}

            {recent.length > 0 && (
              <section aria-label="Últimas mediciones">
                <h3 className="mb-1.5 text-sm font-semibold">Últimas mediciones</h3>
                <div className="overflow-hidden rounded-lg border">
                  <table className="w-full text-sm">
                    <thead className="bg-muted text-left text-xs text-muted-foreground">
                      <tr>
                        <th scope="col" className="px-3 py-1.5 font-medium">Fecha</th>
                        <th scope="col" className="px-3 py-1.5 text-right font-medium">Valor</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y">
                      {recent.map((r, i) => (
                        <tr key={i}>
                          <td className="px-3 py-1.5 text-muted-foreground">{formatDateTime(r[0])}</td>
                          <td className="px-3 py-1.5 text-right font-medium">
                            {formatReading(r[1], r[2], r[3])} <span className="font-normal text-muted-foreground">{param?.unit}</span>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </section>
            )}
            </>
            )}

            <button
              type="button"
              onClick={exportCsv}
              disabled={!history}
              className="flex h-10 w-full items-center justify-center gap-2 rounded-lg border border-input bg-card text-sm font-medium hover:bg-accent disabled:opacity-50"
            >
              <Download className="size-4" aria-hidden />
              Descargar datos (CSV)
            </button>
          </>
        )}
      </div>
    </article>
  )
}

function Stat({ label, value, unit, sub }: { label: string; value: string; unit: string; sub?: string }) {
  return (
    <div className="rounded-lg border bg-card p-2.5">
      <p className="text-[11px] font-medium uppercase tracking-wide text-muted-foreground">{label}</p>
      <p className="mt-0.5 truncate text-base font-semibold">{value}</p>
      <p className="truncate text-[11px] text-muted-foreground">{sub ?? unit}</p>
    </div>
  )
}
