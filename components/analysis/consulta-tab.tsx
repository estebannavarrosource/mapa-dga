'use client'

import { useMemo, useState } from 'react'
import { ArrowRight, MapPin } from 'lucide-react'
import { useQuery } from '@/lib/analysis/client'
import type { ContextEvent } from '@/lib/analysis/events'
import { paramDisplay, principalRank } from '@/lib/analysis/params'
import { placeId } from '@/lib/analysis/places'
import { resolveScope, stationIndex, unitLabel } from '@/lib/analysis/scope'
import type { AnalysisFilters, LatestRow } from '@/lib/analysis/types'
import { formatInt, formatReading, formatShortDay, formatStat } from '@/lib/format'
import type { Meta } from '@/lib/types'
import { cn } from '@/lib/utils'
import { Empty, Loading, Notice, Panel, SmallButton } from './shared'
import { Overview, StationParamSummary } from './summary-tab'
import { usePlaceLabel } from './use-places'

type Props = {
  meta: Meta
  filters: AnalysisFilters
  effective: AnalysisFilters
  placeLoading: boolean
  placeError: boolean
  onFilters: (f: AnalysisFilters) => void
  events: ContextEvent[]
  onShowOnMap: (id: string) => void
}

export function ConsultaTab({ meta, filters, effective, placeLoading, placeError, onFilters, events, onShowOnMap }: Props) {
  const sIdx = useMemo(() => stationIndex(meta), [meta])
  const place = usePlaceLabel(meta, filters.place)

  const singleId = filters.place?.startsWith('est:') ? filters.place.slice(4) : filters.stations.length === 1 ? filters.stations[0] : null
  const station = singleId != null ? (sIdx.get(singleId) ?? null) : null

  const chooseParam = (p: number) => onFilters({ ...filters, param: p })
  const chooseStation = (id: string, p: number | null = filters.param) =>
    onFilters({ ...filters, place: placeId('estacion', id), stations: [], param: p })

  if (placeError) return <Notice tone="warn">No se pudo cargar la cartografía necesaria para resolver este lugar. Intenta de nuevo o elige una estación o un río.</Notice>
  if (placeLoading) return <Loading label="Ubicando las estaciones del lugar elegido…" />

  if (station != null && filters.param != null) {
    return (
      <StationParamSummary
        key={`${station}-${filters.param}`}
        meta={meta}
        station={station}
        param={filters.param}
        filters={effective}
        events={events}
        onShowOnMap={onShowOnMap}
      />
    )
  }
  if (station != null) {
    return <StationOverview meta={meta} station={station} effective={effective} onPick={chooseParam} onShowOnMap={onShowOnMap} />
  }
  return (
    <Territory
      meta={meta}
      filters={filters}
      effective={effective}
      title={place ? place.label : 'Toda la información disponible'}
      kind={place?.kind ?? null}
      onStation={chooseStation}
      onFilters={onFilters}
    />
  )
}

/* ---------------- Una estación, sin parámetro ---------------- */

function StationOverview({
  meta,
  station,
  effective,
  onPick,
  onShowOnMap,
}: {
  meta: Meta
  station: number
  effective: AnalysisFilters
  onPick: (p: number) => void
  onShowOnMap: (id: string) => void
}) {
  const st = meta.stations[station]
  const [all, setAll] = useState(false)
  const scope = useMemo(() => ({ ...resolveScope(meta, { ...effective, param: null }, { allParams: true }), limit: 400, perStation: 1, spark: 12 }), [meta, effective])
  const { data, isLoading } = useQuery('latest', scope, 'station-latest')

  const rows = useMemo(() => {
    if (!data) return []
    return [...data.rows].sort((a, b) => {
      const ra = principalRank(meta.params[a.p]) ?? 999
      const rb = principalRank(meta.params[b.p]) ?? 999
      return ra - rb || b.t - a.t
    })
  }, [data, meta])
  const shown = all ? rows : rows.slice(0, 6)
  const hasCoords = st.loc && st.x != null

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
        <h2 className="text-lg font-semibold text-foreground text-balance">{st.n}</h2>
        <span className="text-xs text-muted-foreground">
          {st.id} · {st.b} · {meta.origins.find((o) => o.id === st.o)?.label ?? st.o}
        </span>
        {hasCoords && (
          <button type="button" onClick={() => onShowOnMap(st.id)} className="flex items-center gap-1 text-xs font-medium text-primary hover:underline">
            <MapPin className="size-3.5" aria-hidden />
            Ver en el mapa
          </button>
        )}
      </div>
      <Panel
        title="Qué se mide en esta estación"
        description="Elige un parámetro para ver cómo se compara su última medición con la historia de la estación."
        actions={
          rows.length > 6 ? (
            <SmallButton onClick={() => setAll((a) => !a)}>{all ? 'Ver menos' : `Ver los ${formatInt(rows.length)} parámetros`}</SmallButton>
          ) : undefined
        }
      >
        {isLoading || !data ? (
          <Loading label="Buscando las mediciones más recientes…" />
        ) : rows.length === 0 ? (
          <Empty title="Esta estación no tiene mediciones en el período elegido.">
            Prueba con el período &quot;Histórico&quot; para ver sus mediciones anteriores.
          </Empty>
        ) : (
          <ul className="grid gap-2 sm:grid-cols-2 xl:grid-cols-3">
            {shown.map((r) => (
              <ParamCard key={r.p} meta={meta} row={r} onPick={() => onPick(r.p)} />
            ))}
          </ul>
        )}
      </Panel>
      <Overview meta={meta} filters={effective} />
    </div>
  )
}

function ParamCard({ meta, row, onPick }: { meta: Meta; row: LatestRow; onPick: () => void }) {
  const pm = meta.params[row.p]
  const d = paramDisplay(pm)
  const diff = row.c === 0 && row.pc === 0 && row.v != null && row.pv != null ? row.v - row.pv : null
  return (
    <li>
      <button
        type="button"
        onClick={onPick}
        className="flex h-full w-full flex-col gap-1 rounded-lg border bg-card p-3 text-left hover:border-primary hover:bg-accent focus-visible:outline-2 focus-visible:outline-ring"
      >
        <span className="flex items-center justify-between gap-2">
          <span className="truncate text-sm font-medium">{d.title}</span>
          <ArrowRight className="size-4 shrink-0 text-muted-foreground" aria-hidden />
        </span>
        <span className="text-xl font-semibold tabular-nums">
          {formatReading(row.v, row.c, row.text ?? undefined)}
          <span className="ml-1 text-sm font-normal text-muted-foreground">{unitLabel(pm.unit)}</span>
        </span>
        <span className="text-xs text-muted-foreground">
          {formatShortDay(row.t)}
          {diff != null && ` · ${diff > 0 ? '+' : ''}${formatStat(diff)} vs. anterior`}
        </span>
      </button>
    </li>
  )
}

/* ---------------- Un territorio o toda la información ---------------- */

function Territory({
  meta,
  filters,
  effective,
  title,
  kind,
  onStation,
  onFilters,
}: {
  meta: Meta
  filters: AnalysisFilters
  effective: AnalysisFilters
  title: string
  kind: string | null
  onStation: (id: string, p?: number | null) => void
  onFilters: (f: AnalysisFilters) => void
}) {
  const baseScope = useMemo(() => resolveScope(meta, effective, { allParams: effective.param == null }), [meta, effective])
  const { data: count } = useQuery('count', baseScope, 'territory-count')
  const latestScope = useMemo(() => ({ ...baseScope, limit: 12, perStation: 1, spark: 0 }), [baseScope])
  const { data: latest, isLoading } = useQuery('latest', latestScope, 'territory-latest')
  const anomalyScope = useMemo(
    () => ({ ...baseScope, config: { minN: 20, extremes: true, iqr: false, iqrK: 1.5, mad: true, madThreshold: 3.5, percentiles: false, abrupt: false } }),
    [baseScope],
  )
  const { data: anomalies } = useQuery('anomalies', anomalyScope, 'territory-anomalies')

  const relevant = useMemo(() => {
    if (!anomalies) return []
    const seen = new Set<string>()
    return [...anomalies.rows]
      .sort((a, b) => b.t - a.t)
      .filter((a) => {
        const k = `${a.s}-${a.p}-${a.t}`
        if (seen.has(k)) return false
        seen.add(k)
        return true
      })
      .slice(0, 5)
  }, [anomalies])
  const noStations = baseScope.stations.length === 0 || (effective.stations.length === 1 && effective.stations[0] === '__sin_estaciones__')

  return (
    <div className="flex flex-col gap-4">
      <div>
        <h2 className="text-lg font-semibold text-foreground text-balance">{title}</h2>
        <p className="text-sm text-muted-foreground">
          {kind ? `${kind} · ` : ''}
          {count
            ? `${formatInt(count.stations)} estaciones con mediciones y ${formatInt(count.records)} resultados en el período elegido.`
            : 'Calculando…'}
        </p>
      </div>

      {noStations || (count && count.records === 0) ? (
        <Empty title="No hay mediciones para esta combinación.">
          {filters.period !== 'all' && (
            <button
              type="button"
              className="text-primary hover:underline"
              onClick={() => onFilters({ ...filters, period: 'all', from: null, to: null })}
            >
              Ver el período histórico completo
            </button>
          )}
          {filters.period === 'all' && 'Prueba quitando el parámetro o algún filtro de Más filtros.'}
        </Empty>
      ) : (
        <>
          <Panel
            title={filters.param != null ? `Última medición de ${paramDisplay(meta.params[filters.param]).title.toLowerCase()}` : 'Mediciones más recientes'}
            description={
              filters.param == null
                ? 'Elige un parámetro arriba para comparar solo el mismo tipo de medición, o abre una estación.'
                : 'Una fila por estación, ordenadas por fecha. Abre una para ver su historia.'
            }
          >
            {isLoading || !latest ? (
              <Loading label="Buscando las mediciones más recientes…" />
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full min-w-[560px] text-sm">
                  <thead>
                    <tr className="border-b text-left text-xs text-muted-foreground">
                      <th className="py-2 pr-3 font-medium">Fecha</th>
                      <th className="py-2 pr-3 font-medium">Estación</th>
                      <th className="py-2 pr-3 font-medium">Parámetro</th>
                      <th className="py-2 pr-3 text-right font-medium">Resultado</th>
                      <th className="py-2 text-right font-medium">Cambio</th>
                    </tr>
                  </thead>
                  <tbody>
                    {[...latest.rows]
                      .sort((a, b) => b.t - a.t)
                      .map((r) => {
                        const pm = meta.params[r.p]
                        const st = meta.stations[r.s]
                        const diff = r.c === 0 && r.pc === 0 && r.v != null && r.pv != null ? r.v - r.pv : null
                        return (
                          <tr key={`${r.s}-${r.p}`} className="border-b last:border-0">
                            <td className="py-2 pr-3 tabular-nums">{formatShortDay(r.t)}</td>
                            <td className="py-2 pr-3">
                              <button type="button" onClick={() => onStation(st.id, r.p)} className="text-left font-medium text-primary hover:underline">
                                {st.n}
                              </button>
                            </td>
                            <td className="py-2 pr-3">{paramDisplay(pm).title}</td>
                            <td className="py-2 pr-3 text-right font-medium tabular-nums">
                              {formatReading(r.v, r.c, r.text ?? undefined)} <span className="font-normal text-muted-foreground">{unitLabel(pm.unit)}</span>
                            </td>
                            <td className={cn('py-2 text-right tabular-nums', diff == null && 'text-muted-foreground')}>
                              {diff == null ? '—' : `${diff > 0 ? '+' : ''}${formatStat(diff)}`}
                            </td>
                          </tr>
                        )
                      })}
                  </tbody>
                </table>
              </div>
            )}
          </Panel>

          {relevant.length > 0 && (
            <Panel
              title="Cambios relevantes"
              description="Mediciones que se alejan del comportamiento histórico de su propia estación. No indican incumplimiento de normas."
            >
              <ul className="flex flex-col divide-y">
                {relevant.map((a) => {
                  const pm = meta.params[a.p]
                  const st = meta.stations[a.s]
                  return (
                    <li key={`${a.s}-${a.p}-${a.t}`} className="flex flex-wrap items-baseline justify-between gap-2 py-2 text-sm">
                      <span className="min-w-0 text-pretty">
                        <button type="button" onClick={() => onStation(st.id, a.p)} className="font-medium text-primary hover:underline">
                          {paramDisplay(pm).title} en {st.n}
                        </button>
                        <span className="text-muted-foreground">
                          {' '}
                          · {formatStat(a.v)} {unitLabel(pm.unit)} el {formatShortDay(a.t)}, {a.direction === 'high' ? 'por encima' : 'por debajo'} de lo habitual (mediana{' '}
                          {formatStat(a.ref.median)})
                        </span>
                      </span>
                    </li>
                  )
                })}
              </ul>
            </Panel>
          )}
        </>
      )}
    </div>
  )
}
