'use client'

import { useMemo, useState } from 'react'
import { ArrowRight, ListTree, MapPin, RotateCcw } from 'lucide-react'
import { useQuery } from '@/lib/analysis/client'
import { eventsFor, type ContextEvent } from '@/lib/analysis/events'
import { downloadAnalysisCsv } from '@/lib/analysis/export'
import { paramKind, resolveScope, stationIndex, unitLabel } from '@/lib/analysis/scope'
import type { AnalysisFilters, Scope } from '@/lib/analysis/types'
import { formatDay, formatInt, formatLongDay, formatPct, formatRatio, formatReading, formatShortDay, formatStat, isoDay } from '@/lib/format'
import { percentileRank, sortedFinite } from '@/lib/stats/core'
import { interpretLatest } from '@/lib/stats/interpret'
import { CMP_EQUAL, countStatus, isQuantified, type Obs } from '@/lib/stats/series'
import type { Meta, Summary } from '@/lib/types'
import { cn } from '@/lib/utils'
import { RecordsDialog } from './records-dialog'
import { ChartLegend, SeriesChart } from './series-chart'
import { ChartFrame, Check, Disclaimer, Empty, ExportButton, Loading, Notice, Panel, Segmented, SmallButton } from './shared'

type Props = {
  meta: Meta
  summary: Summary | undefined
  filters: AnalysisFilters
  onFilters: (f: AnalysisFilters) => void
  events: ContextEvent[]
  onShowOnMap: (id: string) => void
}

type Range = '30d' | '1y' | '5y' | '10y' | 'all'
const RANGE_DAYS: Record<Range, number | null> = { '30d': 30, '1y': 365, '5y': 1826, '10y': 3652, all: null }
const RANGE_OPTS: { value: Range; label: string }[] = [
  { value: '30d', label: '30 días' },
  { value: '1y', label: '1 año' },
  { value: '5y', label: '5 años' },
  { value: '10y', label: '10 años' },
  { value: 'all', label: 'Todo' },
]

export function SummaryTab({ meta, summary, filters, onFilters, events, onShowOnMap }: Props) {
  const [focus, setFocus] = useState<string | null>(null)
  const focusId = focus && filters.stations.includes(focus) ? focus : filters.stations[0] ?? null
  const sIdx = useMemo(() => stationIndex(meta), [meta])
  const station = focusId != null ? sIdx.get(focusId) ?? null : null

  if (station != null && filters.param != null) {
    return (
      <div className="flex flex-col gap-4">
        {filters.stations.length > 1 && (
          <Segmented
            label="Estación analizada"
            value={focusId as string}
            onChange={setFocus}
            options={filters.stations.map((id) => ({ value: id, label: meta.stations[sIdx.get(id) ?? 0]?.n ?? id }))}
          />
        )}
        <StationParamSummary
          key={`${station}-${filters.param}`}
          meta={meta}
          station={station}
          param={filters.param}
          filters={filters}
          events={events}
          onShowOnMap={onShowOnMap}
        />
      </div>
    )
  }

  return (
    <div className="flex flex-col gap-4">
      {station != null && summary && (
        <ParamPicker meta={meta} summary={summary} station={station} onPick={(param) => onFilters({ ...filters, param })} />
      )}
      {station == null && filters.param != null && summary && (
        <StationPicker
          meta={meta}
          summary={summary}
          param={filters.param}
          filters={filters}
          onPick={(id) => onFilters({ ...filters, stations: [id] })}
        />
      )}
      {station == null && filters.param == null && (
        <Notice>
          Selecciona una <strong>estación</strong> y un <strong>parámetro</strong> en la barra de filtros para ver cómo se compara la última
          medición con su historia. También puedes abrir una estación desde el mapa y usar &quot;Analizar estación&quot;.
        </Notice>
      )}
      <Overview meta={meta} filters={filters} />
    </div>
  )
}

/* ---------------- Resumen general ---------------- */

function Overview({ meta, filters }: { meta: Meta; filters: AnalysisFilters }) {
  const scope = useMemo(() => resolveScope(meta, filters), [meta, filters])
  const { data, isLoading } = useQuery('overview', scope, 'overview')
  const [records, setRecords] = useState(false)
  if (isLoading || !data) return <Loading label="Calculando cobertura…" />
  if (!data.records) return <Empty title="No hay mediciones con los filtros aplicados.">Prueba quitando algún filtro o ampliando el período.</Empty>

  const stats: { label: string; value: string; note: string }[] = [
    { label: 'Estaciones con mediciones', value: formatInt(data.stations), note: 'Incluye estaciones sin coordenadas.' },
    { label: 'Mediciones registradas', value: formatInt(data.records), note: `${formatInt(data.quantified)} cuantificadas · ${formatInt(data.censored)} bajo/sobre límite` },
    { label: 'Parámetros monitoreados', value: formatInt(data.params), note: 'Con al menos un registro.' },
    { label: 'Organismos informantes', value: formatInt(data.origins), note: 'Fuentes que reportan a la DGA.' },
    {
      label: 'Período con información',
      value: data.firstT != null ? `${new Date(data.firstT * 864e5).getUTCFullYear()}–${new Date((data.lastT as number) * 864e5).getUTCFullYear()}` : '—',
      note: data.firstT != null ? `${formatDay(data.firstT)} a ${formatDay(data.lastT as number)}` : '',
    },
    { label: 'Última medición', value: data.lastT != null ? formatShortDay(data.lastT) : '—', note: `Fuente actualizada: ${formatDay(meta.range.max)}` },
  ]
  const maxYear = Math.max(1, ...data.byYear.map((y) => y[1]))

  return (
    <>
      <Panel
        title="Cobertura de la información"
        description="Resumen de las mediciones disponibles según los filtros aplicados."
        actions={
          <SmallButton onClick={() => setRecords(true)}>
            <ListTree className="size-3.5" aria-hidden />
            Ver registros
          </SmallButton>
        }
      >
        <dl className="grid grid-cols-2 gap-px overflow-hidden rounded-md border bg-border md:grid-cols-3 xl:grid-cols-6">
          {stats.map((s) => (
            <div key={s.label} className="flex flex-col gap-0.5 bg-card p-3">
              <dt className="text-xs text-muted-foreground">{s.label}</dt>
              <dd className="text-xl font-semibold tabular-nums text-foreground">{s.value}</dd>
              <dd className="text-xs leading-snug text-muted-foreground">{s.note}</dd>
            </div>
          ))}
        </dl>
      </Panel>

      <div className="grid gap-4 lg:grid-cols-[2fr_1fr_1fr]">
        <Panel title="Mediciones por año" description="Cantidad de resultados registrados en cada año.">
          <div className="flex h-44 items-end gap-px" role="img" aria-label="Gráfico de barras de mediciones por año">
            {data.byYear.map(([y, n]) => (
              <div key={y} className="group relative flex h-full flex-1 flex-col justify-end" title={`${y}: ${formatInt(n)} mediciones`}>
                <div className="w-full rounded-t-sm bg-primary/80 group-hover:bg-primary" style={{ height: `${(n / maxYear) * 100}%` }} />
              </div>
            ))}
          </div>
          <div className="mt-1 flex justify-between text-xs text-muted-foreground">
            <span>{data.byYear[0]?.[0]}</span>
            <span>{data.byYear[data.byYear.length - 1]?.[0]}</span>
          </div>
        </Panel>
        <BarList title="Por tipo de punto" rows={data.byBody} />
        <BarList title="Por organismo" rows={data.byOrigin.map(([k, n]) => [meta.origins.find((o) => o.id === k)?.label ?? k, n])} />
      </div>
      <RecordsDialog open={records} onOpenChange={setRecords} meta={meta} scope={scope} filters={filters} title="Mediciones del resumen general" />
    </>
  )
}

function BarList({ title, rows }: { title: string; rows: [string, number][] }) {
  const total = rows.reduce((a, r) => a + r[1], 0) || 1
  return (
    <Panel title={title}>
      <ul className="flex flex-col gap-2">
        {rows.map(([k, n]) => (
          <li key={k} className="text-xs">
            <div className="flex justify-between gap-2">
              <span className="truncate" title={k}>
                {k}
              </span>
              <span className="shrink-0 tabular-nums text-muted-foreground">
                {formatInt(n)} · {formatPct((n / total) * 100)}
              </span>
            </div>
            <div className="mt-1 h-1.5 rounded-full bg-muted">
              <div className="h-full rounded-full bg-primary/80" style={{ width: `${(n / total) * 100}%` }} />
            </div>
          </li>
        ))}
      </ul>
    </Panel>
  )
}

function ParamPicker({ meta, summary, station, onPick }: { meta: Meta; summary: Summary; station: number; onPick: (p: number) => void }) {
  const st = meta.stations[station]
  const entries = (summary[st.id] ?? []).slice().sort((a, b) => b[1] - a[1])
  return (
    <Panel title={`¿Qué se mide en ${st.n}?`} description="Elige un parámetro para ver cómo se compara la última medición con su historia.">
      {entries.length ? (
        <ul className="grid gap-1.5 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
          {entries.slice(0, 40).map(([p, n, , last]) => (
            <li key={p}>
              <button
                type="button"
                onClick={() => onPick(p)}
                className="flex w-full items-center justify-between gap-2 rounded-md border px-3 py-2 text-left text-sm hover:border-primary hover:bg-accent focus-visible:outline-2 focus-visible:outline-ring"
              >
                <span className="min-w-0">
                  <span className="block truncate font-medium">{meta.params[p].label}</span>
                  <span className="block text-xs text-muted-foreground">
                    {formatInt(n)} mediciones · última {formatShortDay(last)}
                  </span>
                </span>
                <ArrowRight className="size-4 shrink-0 text-muted-foreground" aria-hidden />
              </button>
            </li>
          ))}
        </ul>
      ) : (
        <Empty title="Esta estación no tiene mediciones registradas." />
      )}
    </Panel>
  )
}

function StationPicker({
  meta,
  summary,
  param,
  filters,
  onPick,
}: {
  meta: Meta
  summary: Summary
  param: number
  filters: AnalysisFilters
  onPick: (id: string) => void
}) {
  const scope = useMemo(() => resolveScope(meta, filters), [meta, filters])
  const list = scope.stations
    .map((i) => ({ s: meta.stations[i], e: summary[meta.stations[i].id]?.find((x) => x[0] === param) }))
    .filter((x) => x.e)
    .sort((a, b) => (b.e as number[])[3] - (a.e as number[])[3])
  return (
    <Panel
      title={`Estaciones que miden ${meta.params[param].label.toLowerCase()}`}
      description="Elige una estación (ordenadas por medición más reciente)."
    >
      {list.length ? (
        <ul className="grid max-h-80 gap-1.5 overflow-y-auto sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
          {list.map(({ s, e }) => (
            <li key={s.id}>
              <button
                type="button"
                onClick={() => onPick(s.id)}
                className="flex w-full items-center justify-between gap-2 rounded-md border px-3 py-2 text-left text-sm hover:border-primary hover:bg-accent focus-visible:outline-2 focus-visible:outline-ring"
              >
                <span className="min-w-0">
                  <span className="block truncate font-medium">{s.n}</span>
                  <span className="block text-xs text-muted-foreground">
                    {formatInt((e as number[])[1])} mediciones · última {formatShortDay((e as number[])[3])}
                  </span>
                </span>
                <ArrowRight className="size-4 shrink-0 text-muted-foreground" aria-hidden />
              </button>
            </li>
          ))}
        </ul>
      ) : (
        <Empty title="Ninguna estación filtrada mide este parámetro." />
      )}
    </Panel>
  )
}

/* ---------------- Resumen por estación y parámetro ---------------- */

const STATUS_TONE: Record<string, string> = {
  'new-max': 'Nuevo máximo histórico',
  'new-min': 'Nuevo mínimo histórico',
  above: 'Sobre el comportamiento habitual',
  below: 'Bajo el comportamiento habitual',
  central: 'Dentro de la zona central',
  typical: 'Dentro del rango habitual',
  insufficient: 'Historial insuficiente',
  'censored-low': 'Bajo límite analítico',
  'censored-high': 'Sobre límite analítico',
  'no-data': 'Sin mediciones numéricas',
}

function StationParamSummary({
  meta,
  station,
  param,
  filters,
  events,
  onShowOnMap,
}: {
  meta: Meta
  station: number
  param: number
  filters: AnalysisFilters
  events: ContextEvent[]
  onShowOnMap: (id: string) => void
}) {
  const st = meta.stations[station]
  const pm = meta.params[param]
  const unit = unitLabel(pm.unit)
  const { data: obs, isLoading } = useQuery('series', { station, param }, 'summary-series')
  const [range, setRange] = useState<Range>('all')
  const [zoom, setZoom] = useState<[number, number] | null>(null)
  const [showIqr, setShowIqr] = useState(true)
  const [showP90, setShowP90] = useState(false)
  const [showMedian, setShowMedian] = useState(true)
  const [showEvents, setShowEvents] = useState(true)
  const [log, setLog] = useState(false)
  const [records, setRecords] = useState<null | { title: string; to?: number; from?: number }>(null)

  const interp = useMemo(() => (obs ? interpretLatest(obs, { label: pm.label, unit: pm.unit, kind: paramKind(pm) }, 20) : null), [obs, pm])
  const status = useMemo(() => (obs ? countStatus(obs) : null), [obs])
  const evs = useMemo(() => eventsFor(events, meta, [st.id], param), [events, meta, st.id, param])

  const lastT = obs?.length ? obs[obs.length - 1].t : meta.range.max
  const firstT = obs?.length ? obs[0].t : meta.range.min
  const domain: [number, number] = zoom ?? (RANGE_DAYS[range] ? [lastT - (RANGE_DAYS[range] as number), lastT + 1] : [firstT - 5, lastT + 5])

  const lastRows = useMemo(() => {
    if (!obs) return []
    const out: { o: Obs; prev: Obs | null; pct: number | null; refN: number }[] = []
    const numeric = obs.filter((o) => o.v != null)
    for (let k = numeric.length - 1; k >= 0 && out.length < 10; k--) {
      const o = numeric[k]
      const prev = k > 0 ? numeric[k - 1] : null
      const prior = sortedFinite(obs.filter((x) => x.t < o.t && isQuantified(x)).map((x) => x.v as number))
      const r = o.c === CMP_EQUAL && prior.length ? percentileRank(prior, o.v as number) : null
      out.push({ o, prev, pct: r ? r.percentile : null, refN: prior.length })
    }
    return out
  }, [obs])

  const scopeAll: Scope = useMemo(() => ({ stations: [station], params: [param], from: -1e7, to: 1e7 }), [station, param])
  const hasCoords = st.loc && st.x != null

  if (isLoading || !obs) return <Loading label="Cargando historial de la estación…" />
  if (!obs.length) return <Empty title="Esta estación no tiene mediciones del parámetro seleccionado." />

  const ref = interp?.ref ?? null
  const latest = interp?.latest ?? null
  const isInterval = paramKind(pm) === 'interval'
  const insufficient = !ref || ref.n < 20

  const cards = [
    {
      label: 'Última medición',
      value: latest ? formatReading(latest.v, latest.c, latest.text) : '—',
      unit,
      when: latest ? formatLongDay(latest.t) : '',
      help: latest && latest.c !== CMP_EQUAL ? 'Resultado informado respecto de un límite analítico.' : 'Valor más reciente informado por la fuente.',
      onDetail: () => setRecords({ title: 'Última medición' }),
    },
    {
      label: 'Mediana histórica',
      value: ref ? formatStat(ref.p50) : '—',
      unit,
      when: ref ? `${formatInt(ref.n)} mediciones anteriores` : 'Sin antecedentes',
      help: 'La mitad de las mediciones anteriores fue menor y la otra mitad mayor.',
      onDetail: () => setRecords({ title: 'Mediciones anteriores a la última', to: latest ? latest.t : undefined }),
    },
    {
      label: 'Diferencia respecto del histórico',
      value: interp?.diffAbs != null ? `${interp.diffAbs > 0 ? '+' : ''}${formatStat(interp.diffAbs)}` : '—',
      unit,
      when:
        interp?.ratio != null && !isInterval
          ? interp.ratio >= 2
            ? `${formatRatio(interp.ratio)} veces la mediana`
            : `${interp.diffPct! > 0 ? '+' : ''}${formatPct(interp.diffPct, 1)} respecto de la mediana`
          : isInterval
            ? 'Diferencia absoluta (escala sin cero absoluto)'
            : 'Variación porcentual no aplicable',
      help: 'Última medición menos la mediana histórica.',
      onDetail: () => setRecords({ title: 'Mediciones usadas en la comparación', to: latest ? latest.t + 1 : undefined }),
    },
    {
      label: 'Posición histórica',
      value: interp?.rank ? `P${Math.round(interp.rank.percentile)}` : '—',
      unit: '',
      when: interp?.rank
        ? `Supera al ${formatPct((interp.rank.below / interp.rank.n) * 100)} de ${formatInt(interp.rank.n)} mediciones`
        : latest && latest.c !== CMP_EQUAL
          ? 'No calculable para resultados bajo/sobre límite'
          : 'Sin antecedentes suficientes',
      help: 'Percentil por rango medio: los empates cuentan como la mitad.',
      onDetail: () => setRecords({ title: 'Distribución histórica de referencia', to: latest ? latest.t : undefined }),
    },
  ]

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm">
        <h2 className="text-base font-semibold text-foreground">
          {pm.label} <span className="font-normal text-muted-foreground">en</span> {st.n}
        </h2>
        <span className="text-xs text-muted-foreground">
          {st.id} · {st.b} · {meta.origins.find((o) => o.id === st.o)?.label ?? st.o}
        </span>
        {hasCoords ? (
          <button type="button" onClick={() => onShowOnMap(st.id)} className="flex items-center gap-1 text-xs font-medium text-primary hover:underline">
            <MapPin className="size-3.5" aria-hidden />
            Ver en el mapa
          </button>
        ) : (
          <span className="text-xs text-muted-foreground">Sin coordenadas válidas</span>
        )}
      </div>

      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        {cards.map((c) => (
          <div key={c.label} className="flex flex-col gap-1 rounded-lg border bg-card p-4">
            <p className="text-xs font-medium text-muted-foreground">{c.label}</p>
            <p className="text-2xl font-semibold tabular-nums text-foreground">
              {c.value}
              {c.unit && c.value !== '—' && <span className="ml-1 text-sm font-normal text-muted-foreground">{c.unit}</span>}
            </p>
            <p className="text-xs text-foreground">{c.when}</p>
            <p className="text-xs leading-relaxed text-muted-foreground">{c.help}</p>
            <button type="button" onClick={c.onDetail} className="mt-auto self-start pt-1 text-xs font-medium text-primary hover:underline">
              Ver registros
            </button>
          </div>
        ))}
      </div>

      <section aria-labelledby="interp-title" className="rounded-lg border border-primary/25 bg-secondary p-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 id="interp-title" className="text-sm font-semibold text-secondary-foreground">
            ¿Cómo interpretar esta medición?
          </h3>
          {interp && (
            <span className="rounded-full border border-primary/30 bg-card px-2 py-0.5 text-xs font-medium text-secondary-foreground">
              {STATUS_TONE[interp.status]}
            </span>
          )}
        </div>
        <div className="mt-2 flex flex-col gap-1.5 text-sm leading-relaxed text-foreground text-pretty">
          {interp?.sentences.map((s, i) => <p key={i}>{s}</p>)}
        </div>
        {status && (status.below + status.above) > 0 && (
          <p className="mt-2 text-xs leading-relaxed text-muted-foreground">
            {formatInt(status.below + status.above)} de {formatInt(status.total)} resultados de esta serie se informaron bajo o sobre límite analítico. Se
            excluyen de la mediana y los percentiles; si son muchos, la mediana real podría ser distinta.
          </p>
        )}
        <div className="mt-3 border-t border-primary/15 pt-2">
          <Disclaimer />
        </div>
      </section>

      <Panel
        title="Evolución histórica"
        description={
          insufficient
            ? 'Hay menos de 20 mediciones anteriores: las referencias estadísticas son solo orientativas.'
            : 'Las bandas muestran el comportamiento histórico de esta estación; no son límites normativos.'
        }
      >
        <ChartFrame
          title={`${pm.label} — ${st.n} (${unit})`}
          filename={`grafico-${st.id}-${param}.png`}
          actions={
            <>
              <Segmented
                label="Rango del gráfico"
                value={range}
                onChange={(r) => {
                  setRange(r)
                  setZoom(null)
                }}
                options={RANGE_OPTS}
              />
              {zoom && (
                <SmallButton onClick={() => setZoom(null)}>
                  <RotateCcw className="size-3.5" aria-hidden />
                  Quitar zoom
                </SmallButton>
              )}
            </>
          }
        >
          {(full) => (
            <>
              <SeriesChart
                ariaLabel={`Mediciones de ${pm.label} en ${st.n}`}
                series={[{ key: 'a', label: st.n, color: 'var(--series-1)', obs }]}
                unit={unit}
                height={full ? Math.max(320, (typeof window !== 'undefined' ? window.innerHeight : 600) - 180) : 320}
                domain={domain}
                onZoom={setZoom}
                bands={ref ? { p5: ref.p5, p25: ref.p25, p50: ref.p50, p75: ref.p75, p95: ref.p95 } : null}
                showIqr={showIqr}
                showP90={showP90}
                showMedian={showMedian}
                events={showEvents ? evs : []}
                log={log}
              />
              <div className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-1">
                <Check checked={showMedian} onChange={setShowMedian}>
                  Mediana
                </Check>
                <Check checked={showIqr} onChange={setShowIqr}>
                  Banda P25–P75
                </Check>
                <Check checked={showP90} onChange={setShowP90}>
                  Banda P5–P95
                </Check>
                {evs.length > 0 && (
                  <Check checked={showEvents} onChange={setShowEvents}>
                    Eventos
                  </Check>
                )}
                {!isInterval && (
                  <Check checked={log} onChange={setLog}>
                    Escala logarítmica
                  </Check>
                )}
                <span className="text-xs text-muted-foreground">Arrastra sobre el gráfico para ampliar un intervalo.</span>
              </div>
              <ChartLegend
                bands={!!ref}
                showIqr={showIqr}
                showP90={showP90}
                showMedian={showMedian}
                events={showEvents && evs.length > 0}
                hasCensored={(status ? status.below + status.above : 0) > 0}
              />
            </>
          )}
        </ChartFrame>
        {ref && (
          <p className="mt-2 text-xs text-muted-foreground">
            Referencias calculadas con {formatInt(ref.n)} mediciones cuantificadas anteriores a la última ({formatShortDay(obs[0].t)} a{' '}
            {latest ? formatShortDay(latest.t) : '—'}). Mediana {formatStat(ref.p50)} · P25 {formatStat(ref.p25)} · P75 {formatStat(ref.p75)} · P5{' '}
            {formatStat(ref.p5)} · P95 {formatStat(ref.p95)} {unit}.
          </p>
        )}
        {evs.length > 0 && (
          <ul className="mt-2 flex flex-col gap-1 text-xs text-muted-foreground">
            {evs.map((e) => (
              <li key={e.id}>
                <strong className="font-medium text-foreground">{e.name}</strong> ({formatShortDay(e.start)}
                {e.end != null ? ` a ${formatShortDay(e.end)}` : ''}): {e.description} El evento se muestra solo como contexto; no implica una relación causal.
              </li>
            ))}
          </ul>
        )}
      </Panel>

      <Panel
        title="Últimas mediciones"
        actions={
          <>
            <ExportButton
              onClick={() =>
                downloadAnalysisCsv(
                  `ultimas-mediciones-${st.id}.csv`,
                  `Últimas mediciones — ${pm.label} — ${st.n}`,
                  meta,
                  filters,
                  ['Fecha', 'Resultado', 'Unidad', 'Diferencia con medición anterior', 'Percentil histórico', 'Mediciones de referencia'],
                  lastRows.map((r) => [
                    isoDay(r.o.t),
                    formatReading(r.o.v, r.o.c, r.o.text),
                    unit,
                    r.prev && r.o.c === CMP_EQUAL && r.prev.c === CMP_EQUAL ? (r.o.v as number) - (r.prev.v as number) : null,
                    r.pct,
                    r.refN,
                  ]),
                )
              }
            />
            <SmallButton onClick={() => setRecords({ title: 'Todas las mediciones' })}>
              <ListTree className="size-3.5" aria-hidden />
              Ver todas las mediciones
            </SmallButton>
          </>
        }
      >
        <div className="overflow-x-auto">
          <table className="w-full min-w-[520px] text-sm">
            <thead>
              <tr className="border-b text-left text-xs text-muted-foreground">
                <th className="py-2 pr-3 font-medium">Fecha</th>
                <th className="py-2 pr-3 text-right font-medium">Resultado</th>
                <th className="py-2 pr-3 font-medium">Unidad</th>
                <th className="py-2 pr-3 text-right font-medium">Diferencia con la anterior</th>
                <th className="py-2 text-right font-medium">Posición histórica</th>
              </tr>
            </thead>
            <tbody>
              {lastRows.map((r, i) => {
                const d = r.prev && r.o.c === CMP_EQUAL && r.prev.c === CMP_EQUAL ? (r.o.v as number) - (r.prev.v as number) : null
                return (
                  <tr key={i} className="border-b last:border-0">
                    <td className="py-2 pr-3 tabular-nums">{formatShortDay(r.o.t)}</td>
                    <td className="py-2 pr-3 text-right font-medium tabular-nums">{formatReading(r.o.v, r.o.c, r.o.text)}</td>
                    <td className="py-2 pr-3 text-muted-foreground">{unit}</td>
                    <td className="py-2 pr-3 text-right tabular-nums">
                      {d == null ? <span className="text-muted-foreground">—</span> : `${d > 0 ? '+' : ''}${formatStat(d)}`}
                    </td>
                    <td className={cn('py-2 text-right tabular-nums', r.pct == null && 'text-muted-foreground')}>
                      {r.pct == null ? '—' : `P${Math.round(r.pct)}`}
                      {r.pct != null && r.refN < 20 && <span className="ml-1 text-xs text-muted-foreground">(n={r.refN})</span>}
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
        <p className="mt-2 text-xs text-muted-foreground">
          La posición se calcula solo con las mediciones cuantificadas anteriores a cada fecha. &quot;—&quot; indica resultados bajo/sobre límite o
          sin antecedentes.
        </p>
      </Panel>

      {records && (
        <RecordsDialog
          open
          onOpenChange={(o) => !o && setRecords(null)}
          meta={meta}
          scope={{ ...scopeAll, from: records.from ?? -1e7, to: records.to ?? 1e7 }}
          filters={filters}
          title={`${records.title} — ${pm.label}, ${st.n}`}
        />
      )}
    </div>
  )
}
