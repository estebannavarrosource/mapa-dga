'use client'

import { useMemo, useState } from 'react'
import { Eye, EyeOff, ListTree, X } from 'lucide-react'
import { useQuery } from '@/lib/analysis/client'
import type { ContextEvent } from '@/lib/analysis/events'
import { eventsFor } from '@/lib/analysis/events'
import { downloadAnalysisCsv } from '@/lib/analysis/export'
import { paramKind, scopeStations, stationIndex, unitLabel } from '@/lib/analysis/scope'
import type { AnalysisFilters, Scope } from '@/lib/analysis/types'
import { dayFromIso, formatInt, formatPct, formatReading, formatShortDay, formatStat, isoDay } from '@/lib/format'
import { comparePeriods, type Aggregation, type CompareSeries, type PeriodStats, type Window } from '@/lib/stats/compare'
import { describeSorted, sortedFinite } from '@/lib/stats/core'
import { isQuantified, type Obs } from '@/lib/stats/series'
import type { Meta } from '@/lib/types'
import { cn } from '@/lib/utils'
import { BoxPlot } from './box-plot'
import { RecordsDialog } from './records-dialog'
import { SeriesChart } from './series-chart'
import { ChartFrame, Check, Disclaimer, Empty, ExportButton, Loading, Notice, Panel, Segmented, SmallButton, seriesColor, SERIES_SHAPES } from './shared'

type Props = {
  meta: Meta
  filters: AnalysisFilters
  compare: string[]
  onCompare: (ids: string[]) => void
  events: ContextEvent[]
}

type Preset = '30d' | 'year' | 'month' | 'event' | 'custom'
const PRESETS: { value: Preset; label: string }[] = [
  { value: '30d', label: 'Últimos 30 días vs. 30 anteriores' },
  { value: 'year', label: 'Último año vs. año anterior' },
  { value: 'month', label: 'Mismo mes de años anteriores' },
  { value: 'event', label: 'Antes y después de un evento' },
  { value: 'custom', label: 'Dos períodos personalizados' },
]
const MONTHS = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre']
const monthOf = (t: number) => new Date(Math.floor(t) * 864e5).getUTCMonth()
const yearOf = (t: number) => new Date(Math.floor(t) * 864e5).getUTCFullYear()
const dayOfUtc = (y: number, m: number, d = 1) => Math.floor(Date.UTC(y, m, d) / 864e5)

export function CompareTab({ meta, filters, compare, onCompare, events }: Props) {
  if (filters.param == null) {
    return (
      <div className="flex flex-col gap-4">
        <Notice>
          Selecciona un <strong>parámetro</strong> en la barra de filtros para comparar períodos o estaciones. Las comparaciones se hacen siempre
          dentro de un mismo parámetro, con su fracción y unidad, para no mezclar magnitudes distintas.
        </Notice>
        {compare.length > 0 && <CompareList meta={meta} compare={compare} onCompare={onCompare} />}
      </div>
    )
  }
  return (
    <div className="flex flex-col gap-4">
      <TemporalCompare meta={meta} filters={filters} param={filters.param} events={events} />
      <StationCompare meta={meta} filters={filters} param={filters.param} compare={compare} onCompare={onCompare} events={events} />
    </div>
  )
}

function CompareList({ meta, compare, onCompare }: { meta: Meta; compare: string[]; onCompare: (ids: string[]) => void }) {
  const idx = stationIndex(meta)
  return (
    <Panel title="Estaciones agregadas a la comparación">
      <ul className="flex flex-wrap gap-1.5">
        {compare.map((id) => (
          <li key={id}>
            <button
              type="button"
              onClick={() => onCompare(compare.filter((x) => x !== id))}
              aria-label={`Quitar ${meta.stations[idx.get(id) ?? 0]?.n ?? id} de la comparación`}
              className="flex h-7 items-center gap-1 rounded-full border bg-secondary px-2.5 text-xs text-secondary-foreground hover:bg-accent"
            >
              {meta.stations[idx.get(id) ?? 0]?.n ?? id}
              <X className="size-3" aria-hidden />
            </button>
          </li>
        ))}
      </ul>
    </Panel>
  )
}

/* ---------------- Comparación temporal ---------------- */

function TemporalCompare({ meta, filters, param, events }: { meta: Meta; filters: AnalysisFilters; param: number; events: ContextEvent[] }) {
  const pm = meta.params[param]
  const unit = unitLabel(pm.unit)
  const kind = paramKind(pm)
  const stations = useMemo(() => scopeStations(meta, filters), [meta, filters])
  const payload = useMemo(() => ({ stations, param }), [stations, param])
  const { data, isLoading } = useQuery('multi', payload, 'compare-temporal')

  const [preset, setPreset] = useState<Preset>('year')
  const [requireBoth, setRequireBoth] = useState(true)
  const [agg, setAgg] = useState<Aggregation>('all')
  const [eventId, setEventId] = useState<string | null>(null)
  const [eventDays, setEventDays] = useState(365)
  const [custom, setCustom] = useState<{ a0: string; a1: string; b0: string; b1: string }>({ a0: '', a1: '', b0: '', b1: '' })
  const [records, setRecords] = useState<null | 'A' | 'B'>(null)

  const evs = useMemo(() => eventsFor(events, meta, stations.map((i) => meta.stations[i].id), param), [events, meta, stations, param])
  const allEvents = evs.length ? evs : events
  const event = allEvents.find((e) => e.id === eventId) ?? allEvents[0] ?? null

  const lastT = useMemo(() => {
    let m = -Infinity
    for (const s of data ?? []) if (s.obs.length) m = Math.max(m, s.obs[s.obs.length - 1].t)
    return Number.isFinite(m) ? Math.floor(m) : null
  }, [data])

  const setup = useMemo((): { A: Window; B: Window; month?: number; note: string } | null => {
    if (lastT == null) return null
    const ref = lastT + 1
    switch (preset) {
      case '30d':
        return { A: { from: ref - 60, to: ref - 30 }, B: { from: ref - 30, to: ref }, note: 'Ventanas móviles que terminan en la última medición disponible.' }
      case 'year':
        return { A: { from: ref - 730, to: ref - 365 }, B: { from: ref - 365, to: ref }, note: 'Últimos 365 días frente a los 365 días previos.' }
      case 'month': {
        const m = monthOf(lastT)
        const y = yearOf(lastT)
        return {
          A: { from: -1e7, to: dayOfUtc(y, 0) },
          B: { from: dayOfUtc(y, m), to: dayOfUtc(y, m + 1) },
          month: m,
          note: `Mes de ${MONTHS[m]} de ${y} frente a los meses de ${MONTHS[m]} de todos los años anteriores. Controla el efecto estacional.`,
        }
      }
      case 'event': {
        if (!event) return null
        const after = (event.end ?? event.start) + 1
        return {
          A: { from: event.start - eventDays, to: event.start },
          B: { from: after, to: after + eventDays },
          note: `${eventDays} días antes del inicio y ${eventDays} días después ${event.end != null ? 'del término' : 'de la fecha'} del evento "${event.name}".`,
        }
      }
      case 'custom': {
        const a0 = dayFromIso(custom.a0)
        const a1 = dayFromIso(custom.a1)
        const b0 = dayFromIso(custom.b0)
        const b1 = dayFromIso(custom.b1)
        if (a0 == null || a1 == null || b0 == null || b1 == null || a1 < a0 || b1 < b0) return null
        return { A: { from: a0, to: a1 + 1 }, B: { from: b0, to: b1 + 1 }, note: 'Fechas inclusivas.' }
      }
    }
  }, [preset, lastT, event, eventDays, custom])

  const series: CompareSeries[] = useMemo(() => {
    if (!data) return []
    return data.map(({ s, obs }) => {
      const st = meta.stations[s]
      const filtered = setup?.month != null ? obs.filter((o) => monthOf(o.t) === setup.month) : obs
      return { key: `${st.id}|${param}`, stationId: st.id, source: st.o, obs: filtered }
    })
  }, [data, meta, param, setup])

  const result = useMemo(
    () => (setup && series.length ? comparePeriods(series, setup.A, setup.B, { requireBoth, aggregation: agg, kind }) : null),
    [series, setup, requireBoth, agg, kind],
  )

  const rows: { label: string; k: keyof PeriodStats | null; fmt: (p: PeriodStats) => string; diff?: 'mean' | 'median' | 'min' | 'max' | 'p95' | 'sd' }[] = [
    { label: 'Fechas consideradas', k: null, fmt: (p) => (p.firstT != null ? `${formatShortDay(p.firstT)} a ${formatShortDay(p.lastT as number)}` : 'Sin datos') },
    { label: 'Estaciones', k: 'stations', fmt: (p) => formatInt(p.stations) },
    { label: agg === 'all' ? 'Mediciones cuantificadas' : 'Estaciones (medianas)', k: 'n', fmt: (p) => formatInt(p.n) },
    { label: 'Bajo/sobre límite (excluidas)', k: 'censored', fmt: (p) => formatInt(p.censored) },
    { label: 'Promedio', k: 'mean', fmt: (p) => formatStat(p.mean), diff: 'mean' },
    { label: 'Mediana', k: 'median', fmt: (p) => formatStat(p.median), diff: 'median' },
    { label: 'Mínimo', k: 'min', fmt: (p) => formatStat(p.min), diff: 'min' },
    { label: 'Máximo', k: 'max', fmt: (p) => formatStat(p.max), diff: 'max' },
    { label: 'Percentil 95', k: 'p95', fmt: (p) => formatStat(p.p95), diff: 'p95' },
    { label: 'Desviación estándar', k: 'sd', fmt: (p) => formatStat(p.sd), diff: 'sd' },
  ]

  const winLabel = (w: Window) => `${w.from <= -1e6 ? 'inicio' : formatShortDay(w.from)} a ${formatShortDay(w.to - 1)}`

  const exportCsv = () => {
    if (!result || !setup) return
    downloadAnalysisCsv(
      `comparacion-${param}.csv`,
      `Comparación temporal — ${pm.label} (${unit}) — ${PRESETS.find((p) => p.value === preset)?.label}`,
      meta,
      filters,
      ['Indicador', `Período A (${winLabel(setup.A)})`, `Período B (${winLabel(setup.B)})`, 'Diferencia absoluta (B − A)', 'Variación porcentual'],
      [
        ...rows.map((r) => [r.label, r.fmt(result.a), r.fmt(result.b), r.diff ? result.diff[r.diff].abs : '', r.diff ? result.diff[r.diff].pct : '']),
        ['Agregación', agg === 'all' ? 'Todas las mediciones' : 'Mediana por estación', '', '', ''],
        ['Solo estaciones con datos en ambos períodos', requireBoth ? 'Sí' : 'No', '', '', ''],
        ['Estaciones excluidas', result.excluded.map((k) => k.split('|')[0]).join(' '), '', '', ''],
      ],
    )
  }

  const recordScope = (w: Window): Scope => ({
    stations: (result?.included ?? []).map((k) => stationIndex(meta).get(k.split('|')[0]) as number),
    params: [param],
    from: w.from,
    to: w.to,
  })

  return (
    <Panel
      title={`Comparación temporal — ${pm.label}`}
      description="Compara dos períodos de las estaciones filtradas. Los cambios se muestran sin calificarlos como buenos o malos."
      actions={result ? <ExportButton onClick={exportCsv} /> : undefined}
    >
      <div className="flex flex-col gap-3">
        <div role="radiogroup" aria-label="Tipo de comparación" className="flex flex-wrap gap-1.5">
          {PRESETS.map((p) => (
            <button
              key={p.value}
              type="button"
              role="radio"
              aria-checked={preset === p.value}
              onClick={() => setPreset(p.value)}
              className={cn(
                'rounded-md border px-2.5 py-1.5 text-xs font-medium focus-visible:outline-2 focus-visible:outline-ring',
                preset === p.value ? 'border-primary bg-primary text-primary-foreground' : 'bg-card hover:bg-accent',
              )}
            >
              {p.label}
            </button>
          ))}
        </div>

        {preset === 'event' && (
          <div className="flex flex-wrap items-end gap-3">
            {allEvents.length ? (
              <>
                <label className="flex flex-col gap-1 text-xs font-medium text-muted-foreground">
                  Evento
                  <select
                    value={event?.id ?? ''}
                    onChange={(e) => setEventId(e.target.value)}
                    className="h-9 rounded-md border border-input bg-card px-2 text-sm text-foreground"
                  >
                    {allEvents.map((e) => (
                      <option key={e.id} value={e.id}>
                        {e.name} ({formatShortDay(e.start)})
                      </option>
                    ))}
                  </select>
                </label>
                <Segmented
                  label="Ventana antes y después"
                  value={String(eventDays)}
                  onChange={(v) => setEventDays(Number(v))}
                  options={[
                    { value: '30', label: '30 días' },
                    { value: '90', label: '90 días' },
                    { value: '365', label: '1 año' },
                  ]}
                />
              </>
            ) : (
              <p className="text-xs text-muted-foreground">No hay eventos configurados en public/config/eventos.json.</p>
            )}
          </div>
        )}
        {preset === 'custom' && (
          <div className="grid gap-3 sm:grid-cols-2">
            {(['a', 'b'] as const).map((k) => (
              <fieldset key={k} className="flex flex-wrap gap-2 rounded-md border p-2">
                <legend className="px-1 text-xs font-medium text-muted-foreground">{k === 'a' ? 'Período A — Referencia' : 'Período B — Comparación'}</legend>
                {(['0', '1'] as const).map((e) => (
                  <label key={e} className="flex flex-1 flex-col gap-1 text-xs text-muted-foreground">
                    {e === '0' ? 'Desde' : 'Hasta'}
                    <input
                      type="date"
                      value={custom[`${k}${e}`]}
                      onChange={(ev) => setCustom({ ...custom, [`${k}${e}`]: ev.target.value })}
                      className="h-9 rounded-md border border-input bg-card px-2 text-sm text-foreground"
                    />
                  </label>
                ))}
              </fieldset>
            ))}
          </div>
        )}

        <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
          <Check checked={requireBoth} onChange={setRequireBoth}>
            Comparar solamente estaciones con datos en ambos períodos
          </Check>
          <Segmented
            label="Agregación"
            value={agg}
            onChange={setAgg}
            options={[
              { value: 'all', label: 'Todas las mediciones' },
              { value: 'station-median', label: 'Mediana por estación' },
            ]}
          />
        </div>
        <p className="text-xs leading-relaxed text-muted-foreground">
          {agg === 'all'
            ? '"Todas las mediciones" junta todos los resultados: las estaciones con más muestreos pesan más.'
            : '"Mediana por estación" calcula primero la mediana de cada estación y luego resume esas medianas: cada estación pesa lo mismo.'}{' '}
          La coincidencia de series considera estación, parámetro (que define fracción y unidad) y organismo informante.
        </p>

        {isLoading || !data ? (
          <Loading />
        ) : !setup ? (
          <Empty title="Define ambos períodos para calcular la comparación." />
        ) : !result || (!result.a.n && !result.b.n) ? (
          <Empty title="No hay mediciones cuantificadas en los períodos elegidos.">
            {result && result.excluded.length > 0 && `${result.excluded.length} estaciones tienen datos solo en uno de los períodos.`}
          </Empty>
        ) : (
          <>
            <p className="text-xs text-muted-foreground">{setup.note}</p>
            <div className="overflow-x-auto">
              <table className="w-full min-w-[600px] text-sm">
                <thead>
                  <tr className="border-b text-left text-xs">
                    <th className="py-2 pr-3 font-medium text-muted-foreground">Indicador ({unit})</th>
                    <th className="py-2 pr-3 text-right font-semibold">
                      <span className="block text-foreground">Período A — Referencia</span>
                      <span className="block font-normal text-muted-foreground">{winLabel(setup.A)}</span>
                    </th>
                    <th className="py-2 pr-3 text-right font-semibold">
                      <span className="block text-foreground">Período B — Comparación</span>
                      <span className="block font-normal text-muted-foreground">{winLabel(setup.B)}</span>
                    </th>
                    <th className="py-2 text-right font-medium text-muted-foreground">Diferencia (B − A)</th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map((r) => {
                    const d = r.diff ? result.diff[r.diff] : null
                    const big = d?.pct != null && Math.abs(d.pct) >= 25
                    return (
                      <tr key={r.label} className="border-b last:border-0">
                        <th scope="row" className="py-2 pr-3 text-left font-normal text-muted-foreground">
                          {r.label}
                        </th>
                        <td className="py-2 pr-3 text-right tabular-nums">{r.fmt(result.a)}</td>
                        <td className="py-2 pr-3 text-right tabular-nums">{r.fmt(result.b)}</td>
                        <td className={cn('py-2 text-right tabular-nums', big && 'font-semibold')}>
                          {d && d.abs != null ? (
                            <>
                              {d.abs > 0 ? '▲ +' : d.abs < 0 ? '▼ ' : ''}
                              {formatStat(d.abs)}
                              {d.pct != null && (
                                <span className="ml-1 text-xs text-muted-foreground">
                                  ({d.pct > 0 ? '+' : ''}
                                  {formatPct(d.pct, 1)})
                                </span>
                              )}
                            </>
                          ) : (
                            <span className="text-muted-foreground">—</span>
                          )}
                        </td>
                      </tr>
                    )
                  })}
                </tbody>
              </table>
            </div>
            <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
              <span>
                {formatInt(result.included.length)} estaciones incluidas
                {result.excluded.length > 0 && ` · ${formatInt(result.excluded.length)} excluidas por no tener datos en ambos períodos`}.
              </span>
              <SmallButton onClick={() => setRecords('A')}>
                <ListTree className="size-3.5" aria-hidden />
                Registros A
              </SmallButton>
              <SmallButton onClick={() => setRecords('B')}>
                <ListTree className="size-3.5" aria-hidden />
                Registros B
              </SmallButton>
            </div>
            {kind === 'interval' && <p className="text-xs text-muted-foreground">Para {pm.label} no se calcula variación porcentual (escala sin cero absoluto).</p>}
            {result.warnings.map((w) => (
              <Notice key={w} tone="warn">
                {w}
              </Notice>
            ))}
            <Disclaimer />
          </>
        )}
      </div>
      {records && setup && (
        <RecordsDialog
          open
          onOpenChange={(o) => !o && setRecords(null)}
          meta={meta}
          scope={recordScope(records === 'A' ? setup.A : setup.B)}
          filters={filters}
          title={`Registros del período ${records} — ${pm.label}`}
          description={setup.month != null ? `Incluye todos los meses del rango; la comparación usa solo ${MONTHS[setup.month]}.` : undefined}
        />
      )}
    </Panel>
  )
}

/* ---------------- Comparación entre estaciones ---------------- */

function StationCompare({
  meta,
  filters,
  param,
  compare,
  onCompare,
  events,
}: {
  meta: Meta
  filters: AnalysisFilters
  param: number
  compare: string[]
  onCompare: (ids: string[]) => void
  events: ContextEvent[]
}) {
  const pm = meta.params[param]
  const unit = unitLabel(pm.unit)
  const idx = useMemo(() => stationIndex(meta), [meta])
  const ids = compare.length ? compare : filters.stations
  const stations = useMemo(() => ids.map((id) => idx.get(id)).filter((x): x is number => x != null).slice(0, 12), [ids, idx])
  const payload = useMemo(() => (stations.length ? { stations, param } : null), [stations, param])
  const { data, isLoading } = useQuery('multi', payload, 'compare-stations')
  const [hidden, setHidden] = useState<Set<string>>(new Set())
  const [mode, setMode] = useState<'overlay' | 'small'>('overlay')
  const [log, setLog] = useState(false)
  const [zoom, setZoom] = useState<[number, number] | null>(null)

  const rows = useMemo(
    () =>
      (data ?? []).map(({ s, obs }, k) => {
        const st = meta.stations[s]
        const q = sortedFinite(obs.filter(isQuantified).map((o) => o.v as number))
        let latest: Obs | null = null
        for (let i = obs.length - 1; i >= 0; i--)
          if (obs[i].v != null) {
            latest = obs[i]
            break
          }
        return { s, st, obs, d: describeSorted(q), latest, color: seriesColor(k), shape: SERIES_SHAPES[k % SERIES_SHAPES.length], total: obs.length }
      }),
    [data, meta],
  )
  const withData = rows.filter((r) => r.obs.length)
  const visible = withData.filter((r) => !hidden.has(r.st.id))

  const domain = useMemo((): [number, number] => {
    if (zoom) return zoom
    let a = Infinity
    let b = -Infinity
    for (const r of visible) if (r.obs.length) {
      a = Math.min(a, r.obs[0].t)
      b = Math.max(b, r.obs[r.obs.length - 1].t)
    }
    return Number.isFinite(a) ? [a - 5, b + 5] : [meta.range.min, meta.range.max]
  }, [visible, zoom, meta])

  const yDomain = useMemo((): [number, number] | undefined => {
    let lo = Infinity
    let hi = -Infinity
    for (const r of visible)
      for (const o of r.obs)
        if (o.v != null && o.t >= domain[0] && o.t <= domain[1] && (!log || o.v > 0)) {
          lo = Math.min(lo, o.v)
          hi = Math.max(hi, o.v)
        }
    if (!Number.isFinite(lo)) return undefined
    if (log) return [lo / 1.3, hi * 1.3]
    const pad = (hi - lo || Math.abs(hi) || 1) * 0.08
    return [lo - pad, hi + pad]
  }, [visible, domain, log])

  const evs = useMemo(() => eventsFor(events, meta, ids, param), [events, meta, ids, param])
  const chartSeries = withData.map((r) => ({ key: r.st.id, label: r.st.n, color: r.color, shape: r.shape, obs: r.obs, hidden: hidden.has(r.st.id) }))

  const toggle = (id: string) => {
    const n = new Set(hidden)
    if (n.has(id)) n.delete(id)
    else n.add(id)
    setHidden(n)
  }

  const exportCsv = () =>
    downloadAnalysisCsv(
      `comparacion-estaciones-${param}.csv`,
      `Comparación entre estaciones — ${pm.label} (${unit})`,
      meta,
      filters,
      ['Código', 'Estación', 'Registros', 'Cuantificados', 'Última fecha', 'Última medición', 'Mínimo', 'P25', 'Mediana histórica', 'P75', 'Máximo', 'Desv. estándar'],
      withData.map((r) => [
        r.st.id,
        r.st.n,
        r.total,
        r.d?.n ?? 0,
        r.latest ? isoDay(r.latest.t) : '',
        r.latest ? formatReading(r.latest.v, r.latest.c, r.latest.text) : '',
        r.d?.min,
        r.d?.p25,
        r.d?.p50,
        r.d?.p75,
        r.d?.max,
        r.d?.sd,
      ]),
    )

  return (
    <Panel
      title={`Comparación entre estaciones — ${pm.label}`}
      description={
        compare.length
          ? 'Estaciones agregadas desde las fichas del mapa.'
          : 'Usa "Agregar a comparación" en la ficha de una estación, o selecciona varias estaciones en los filtros.'
      }
      actions={withData.length ? <ExportButton onClick={exportCsv} /> : undefined}
    >
      {compare.length > 0 && (
        <div className="mb-3 flex flex-wrap items-center gap-2">
          <SmallButton onClick={() => onCompare([])}>Vaciar comparación</SmallButton>
        </div>
      )}
      {!stations.length ? (
        <Empty title="Aún no hay estaciones para comparar." />
      ) : isLoading || !data ? (
        <Loading />
      ) : !withData.length ? (
        <Empty title="Ninguna de las estaciones elegidas tiene mediciones de este parámetro." />
      ) : (
        <div className="flex flex-col gap-4">
          {ids.length > 12 && <Notice tone="warn">Se muestran las primeras 12 estaciones para mantener la legibilidad.</Notice>}
          <ul className="flex flex-wrap gap-1.5" aria-label="Mostrar u ocultar estaciones">
            {rows.map((r) => (
              <li key={r.st.id}>
                <button
                  type="button"
                  disabled={!r.obs.length}
                  aria-pressed={!hidden.has(r.st.id)}
                  onClick={() => toggle(r.st.id)}
                  className={cn(
                    'flex h-7 items-center gap-1.5 rounded-full border px-2.5 text-xs disabled:opacity-50',
                    hidden.has(r.st.id) ? 'text-muted-foreground' : 'bg-card',
                  )}
                >
                  <span className="size-2.5 rounded-full" style={{ background: r.color }} aria-hidden />
                  {r.st.n}
                  {!r.obs.length ? ' (sin datos)' : hidden.has(r.st.id) ? <EyeOff className="size-3" aria-hidden /> : <Eye className="size-3" aria-hidden />}
                </button>
              </li>
            ))}
          </ul>

          <ChartFrame
            title={`${pm.label} por estación (${unit})`}
            filename={`comparacion-estaciones-${param}.png`}
            actions={
              <>
                <Segmented
                  label="Tipo de gráfico"
                  value={mode}
                  onChange={setMode}
                  options={[
                    { value: 'overlay', label: 'Superpuesto' },
                    { value: 'small', label: 'Individuales' },
                  ]}
                />
                {zoom && <SmallButton onClick={() => setZoom(null)}>Quitar zoom</SmallButton>}
              </>
            }
          >
            {(full) =>
              mode === 'overlay' ? (
                <SeriesChart
                  ariaLabel={`${pm.label} en ${visible.length} estaciones`}
                  series={chartSeries}
                  unit={unit}
                  height={full ? 520 : 340}
                  domain={domain}
                  onZoom={setZoom}
                  bands={null}
                  events={evs}
                  highlightLatest={false}
                  log={log}
                  yDomain={yDomain}
                />
              ) : (
                <div className="grid gap-3 md:grid-cols-2">
                  {chartSeries
                    .filter((s) => !s.hidden)
                    .map((s) => (
                      <div key={s.key}>
                        <p className="mb-1 truncate text-xs font-medium" style={{ color: s.color }}>
                          {s.label}
                        </p>
                        <SeriesChart
                          ariaLabel={`${pm.label} en ${s.label}`}
                          series={[s]}
                          unit={unit}
                          height={170}
                          compact
                          domain={domain}
                          onZoom={setZoom}
                          bands={null}
                          events={evs}
                          log={log}
                          yDomain={yDomain}
                        />
                      </div>
                    ))}
                </div>
              )
            }
          </ChartFrame>
          <div className="flex flex-wrap gap-x-4 gap-y-1">
            {paramKind(pm) === 'ratio' && (
              <Check checked={log} onChange={setLog}>
                Escala logarítmica
              </Check>
            )}
            <span className="text-xs text-muted-foreground">
              Escala común: todas las series comparten parámetro, fracción y unidad. Las líneas solo unen mediciones de una misma estación; los
              símbolos huecos indican resultados bajo o sobre límite analítico.
            </span>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full min-w-[640px] text-sm">
              <thead>
                <tr className="border-b text-left text-xs text-muted-foreground">
                  <th className="py-2 pr-3 font-medium">Estación</th>
                  <th className="py-2 pr-3 text-right font-medium">Última medición</th>
                  <th className="py-2 pr-3 font-medium">Fecha</th>
                  <th className="py-2 pr-3 text-right font-medium">Mediana histórica</th>
                  <th className="py-2 pr-3 text-right font-medium">P25 – P75</th>
                  <th className="py-2 text-right font-medium">Registros</th>
                </tr>
              </thead>
              <tbody>
                {withData.map((r) => (
                  <tr key={r.st.id} className="border-b last:border-0">
                    <td className="py-2 pr-3">
                      <span className="mr-1.5 inline-block size-2.5 rounded-full align-middle" style={{ background: r.color }} aria-hidden />
                      {r.st.n} <span className="text-xs text-muted-foreground">{r.st.id}</span>
                    </td>
                    <td className="py-2 pr-3 text-right font-medium tabular-nums">
                      {r.latest ? formatReading(r.latest.v, r.latest.c, r.latest.text) : '—'}
                    </td>
                    <td className="py-2 pr-3 tabular-nums">{r.latest ? formatShortDay(r.latest.t) : '—'}</td>
                    <td className="py-2 pr-3 text-right tabular-nums">{formatStat(r.d?.p50)}</td>
                    <td className="py-2 pr-3 text-right tabular-nums">
                      {r.d ? `${formatStat(r.d.p25)} – ${formatStat(r.d.p75)}` : '—'}
                    </td>
                    <td className="py-2 text-right tabular-nums">
                      {formatInt(r.d?.n ?? 0)}
                      <span className="text-xs text-muted-foreground"> / {formatInt(r.total)}</span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <BoxPlot
            ariaLabel={`Diagrama de caja de ${pm.label} por estación`}
            unit={unit}
            log={log}
            items={visible.map((r) => ({ key: r.st.id, label: r.st.n, color: r.color, d: r.d }))}
          />
        </div>
      )}
    </Panel>
  )
}
