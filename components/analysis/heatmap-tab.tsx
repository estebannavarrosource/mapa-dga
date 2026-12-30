'use client'

import { useMemo, useState } from 'react'
import { ArrowDownUp, BarChart3, MapPin, Search } from 'lucide-react'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { useQuery } from '@/lib/analysis/client'
import { downloadAnalysisCsv } from '@/lib/analysis/export'
import { resolveScope, unitLabel } from '@/lib/analysis/scope'
import type { AnalysisFilters, HeatCell, HeatRow } from '@/lib/analysis/types'
import { formatInt, formatReading, formatShortDay, formatStat, isoDay, normalize } from '@/lib/format'
import type { Meta } from '@/lib/types'
import { cn } from '@/lib/utils'
import { RecordsDialog } from './records-dialog'
import { SeriesChart } from './series-chart'
import { ChartFrame, Disclaimer, Empty, ExportButton, Loading, Notice, Panel, Segmented, SmallButton } from './shared'
import { MultiSelect } from './multi-select'

type Metric = 'pct' | 'latest' | 'dev' | 'median' | 'mean' | 'max' | 'count'
const METRICS: { value: Metric; label: string }[] = [
  { value: 'pct', label: 'Percentil de la última' },
  { value: 'latest', label: 'Última medición' },
  { value: 'dev', label: 'Desviación de la mediana' },
  { value: 'median', label: 'Mediana' },
  { value: 'mean', label: 'Promedio' },
  { value: 'max', label: 'Máximo' },
  { value: 'count', label: 'Cantidad' },
]
const MIN_N = 20

/** Escala divergente por posición histórica (se normaliza en la propia serie). */
function bucket(pct: number) {
  if (pct < 10) return { bg: 'var(--heat-low-2)', fg: 'var(--primary-foreground)', label: 'Históricamente bajo' }
  if (pct < 25) return { bg: 'var(--heat-low-1)', fg: 'var(--foreground)', label: 'Bajo la zona central' }
  if (pct <= 75) return { bg: 'var(--heat-mid)', fg: 'var(--foreground)', label: 'Zona central' }
  if (pct <= 90) return { bg: 'var(--heat-high-1)', fg: 'var(--foreground)', label: 'Sobre la zona central' }
  return { bg: 'var(--heat-high-2)', fg: 'var(--primary-foreground)', label: 'Históricamente alto' }
}

function cellText(c: HeatCell, m: Metric) {
  switch (m) {
    case 'pct':
      return c.pct != null ? `P${Math.round(c.pct)}` : c.latestC ? (c.latestC === 1 ? '<LD' : '>LD') : c.latestV != null ? 'n<20' : '—'
    case 'latest':
      return c.latestV != null ? formatReading(c.latestV, c.latestC) : '—'
    case 'dev':
      return c.devAbs != null ? `${c.devAbs > 0 ? '+' : ''}${formatStat(c.devAbs)}` : '—'
    case 'median':
      return formatStat(c.median)
    case 'mean':
      return formatStat(c.mean)
    case 'max':
      return formatStat(c.max)
    case 'count':
      return formatInt(c.n)
  }
}

function sortValue(c: HeatCell | undefined, m: Metric) {
  if (!c) return null
  switch (m) {
    case 'pct':
      return c.pct
    case 'latest':
      return c.latestV
    case 'dev':
      return c.devAbs
    case 'median':
      return c.median
    case 'mean':
      return c.mean
    case 'max':
      return c.max
    case 'count':
      return c.n
  }
}

export function HeatmapSection({ meta, filters, onShowOnMap }: { meta: Meta; filters: AnalysisFilters; onShowOnMap: (id: string) => void }) {
  const scope = useMemo(() => ({ ...resolveScope(meta, filters, { allParams: true }), minN: MIN_N }), [meta, filters])
  const { data, isLoading, isValidating } = useQuery('heatmap', scope, 'heatmap')
  const [metric, setMetric] = useState<Metric>('pct')
  const [q, setQ] = useState('')
  const [sortBy, setSortBy] = useState<{ p: number | null; dir: 1 | -1 }>({ p: null, dir: 1 })
  const [visibleParams, setVisibleParams] = useState<string[]>([])
  const [group, setGroup] = useState(true)
  const [sel, setSel] = useState<{ row: HeatRow; cell: HeatCell } | null>(null)

  const allParams = useMemo(() => {
    const set = new Set<number>()
    for (const r of data ?? []) for (const c of r.cells) set.add(c.p)
    return [...set]
  }, [data])

  const columns = useMemo(() => {
    let cols = allParams
    if (visibleParams.length) cols = cols.filter((p) => visibleParams.includes(String(p)))
    else if (filters.param != null) cols = cols.filter((p) => p === filters.param).concat(cols.filter((p) => p !== filters.param).slice(0, 29))
    else {
      // por defecto, los 30 parámetros con más series para mantener legibilidad
      const freq = new Map<number, number>()
      for (const r of data ?? []) for (const c of r.cells) freq.set(c.p, (freq.get(c.p) ?? 0) + 1)
      cols = [...cols].sort((a, b) => (freq.get(b) ?? 0) - (freq.get(a) ?? 0)).slice(0, 30)
    }
    return [...cols].sort((a, b) =>
      group ? meta.params[a].g.localeCompare(meta.params[b].g, 'es') || meta.params[a].label.localeCompare(meta.params[b].label, 'es') : meta.params[a].label.localeCompare(meta.params[b].label, 'es'),
    )
  }, [allParams, visibleParams, filters.param, data, group, meta])

  const rows = useMemo(() => {
    const n = normalize(q)
    let r = (data ?? []).filter((x) => !n || normalize(`${meta.stations[x.s].n} ${meta.stations[x.s].id}`).includes(n))
    const cellMap = (row: HeatRow) => new Map(row.cells.map((c) => [c.p, c]))
    if (sortBy.p != null) {
      const p = sortBy.p
      r = r
        .map((row) => ({ row, v: sortValue(cellMap(row).get(p), metric) }))
        .sort((a, b) => (a.v == null ? 1 : b.v == null ? -1 : (a.v - b.v) * sortBy.dir))
        .map((x) => x.row)
    } else r = [...r].sort((a, b) => meta.stations[a.s].n.localeCompare(meta.stations[b.s].n, 'es') * sortBy.dir)
    return r.map((row) => ({ row, map: cellMap(row) }))
  }, [data, q, sortBy, metric, meta])

  const groups = useMemo(() => {
    if (!group) return null
    const out: { g: string; span: number }[] = []
    for (const p of columns) {
      const g = meta.params[p].g
      if (out.length && out[out.length - 1].g === g) out[out.length - 1].span++
      else out.push({ g, span: 1 })
    }
    return out
  }, [columns, group, meta])

  const colored = metric === 'pct' || metric === 'latest' || metric === 'dev'

  const exportCsv = () =>
    downloadAnalysisCsv(
      'mapa-de-calor.csv',
      `Mapa de calor — ${METRICS.find((m) => m.value === metric)?.label}`,
      meta,
      filters,
      ['Código', 'Estación', 'Parámetro', 'Unidad', 'Última fecha', 'Última medición', 'Percentil histórico', 'Mediana histórica previa', 'Desviación', 'Mediana', 'Promedio', 'Máximo', 'Mediciones', 'Antecedentes'],
      rows.flatMap(({ row, map }) =>
        columns
          .map((p) => map.get(p))
          .filter((c): c is HeatCell => !!c)
          .map((c) => [
            meta.stations[row.s].id,
            meta.stations[row.s].n,
            meta.params[c.p].label,
            unitLabel(meta.params[c.p].unit),
            c.latestT != null ? isoDay(c.latestT) : '',
            c.latestV != null ? formatReading(c.latestV, c.latestC) : '',
            c.pct,
            c.refMedian,
            c.devAbs,
            c.median,
            c.mean,
            c.max,
            c.n,
            c.refN,
          ]),
      ),
    )

  return (
    <Panel
      title="Mapa de calor"
      description="Filas: estaciones. Columnas: parámetros. Cada celda se compara solo con la historia de su propia serie; no se comparan magnitudes con unidades distintas."
      actions={data?.length ? <ExportButton onClick={exportCsv} /> : undefined}
    >
      <div className="flex flex-col gap-3">
        <div className="flex flex-wrap items-end gap-3">
          <div className="flex flex-col gap-1">
            <span className="text-xs font-medium text-muted-foreground">Métrica</span>
            <select
              value={metric}
              onChange={(e) => setMetric(e.target.value as Metric)}
              className="h-9 rounded-md border border-input bg-card px-2 text-sm"
              aria-label="Métrica del mapa de calor"
            >
              {METRICS.map((m) => (
                <option key={m.value} value={m.value}>
                  {m.label}
                </option>
              ))}
            </select>
          </div>
          <label className="flex flex-col gap-1 text-xs font-medium text-muted-foreground">
            Buscar estación
            <span className="relative">
              <Search className="pointer-events-none absolute left-2 top-1/2 size-3.5 -translate-y-1/2" aria-hidden />
              <input
                value={q}
                onChange={(e) => setQ(e.target.value)}
                placeholder="Nombre o código"
                className="h-9 w-56 rounded-md border border-input bg-card pl-7 pr-2 text-sm text-foreground"
              />
            </span>
          </label>
          <MultiSelect
            className="w-64"
            label="Parámetros visibles"
            placeholder={filters.param != null ? 'Parámetro filtrado + 29' : '30 más frecuentes'}
            options={allParams
              .map((p) => ({ value: String(p), label: meta.params[p].label, hint: `${meta.params[p].g} · ${unitLabel(meta.params[p].unit)}` }))
              .sort((a, b) => a.label.localeCompare(b.label, 'es'))}
            value={visibleParams}
            onChange={setVisibleParams}
          />
          <Segmented
            label="Agrupar columnas"
            value={group ? 'g' : 'n'}
            onChange={(v) => setGroup(v === 'g')}
            options={[
              { value: 'g', label: 'Por familia' },
              { value: 'n', label: 'Alfabético' },
            ]}
          />
        </div>

        <Legend colored={colored} metric={metric} />

        {isLoading || !data ? (
          <Loading label="Calculando matriz…" />
        ) : !rows.length || !columns.length ? (
          <Empty title="No hay series con los filtros aplicados." />
        ) : (
          <ChartFrame title="Mapa de calor" filename="mapa-de-calor.png">
            {(full) => (
              <div
                className={cn('overflow-auto rounded-md border', full ? 'max-h-[calc(100dvh-120px)]' : 'max-h-[620px]', isValidating && 'opacity-70')}
                tabIndex={0}
                aria-label="Matriz estaciones por parámetros (desplazable)"
              >
                <table className="border-separate border-spacing-0 text-xs">
                  <thead>
                    {groups && (
                      <tr>
                        <th className="sticky left-0 top-0 z-30 h-6 border-b bg-muted" />
                        {groups.map((g, i) => (
                          <th key={i} colSpan={g.span} className="sticky top-0 z-20 h-6 truncate border-b border-l bg-muted px-1 text-left font-medium text-muted-foreground" title={g.g}>
                            <span className="block max-w-[calc(var(--w)*1px)] truncate" style={{ ['--w' as string]: g.span * 56 }}>
                              {g.g}
                            </span>
                          </th>
                        ))}
                      </tr>
                    )}
                    <tr>
                      <th
                        className={cn('sticky left-0 z-30 h-28 min-w-[200px] border-b bg-muted px-2 text-left align-bottom', groups ? 'top-6' : 'top-0')}
                        scope="col"
                      >
                        <button
                          type="button"
                          onClick={() => setSortBy({ p: null, dir: sortBy.p == null ? ((-sortBy.dir) as 1 | -1) : 1 })}
                          className="flex items-center gap-1 pb-1 font-medium"
                        >
                          Estación <ArrowDownUp className="size-3" aria-hidden />
                        </button>
                      </th>
                      {columns.map((p) => (
                        <th
                          key={p}
                          scope="col"
                          aria-sort={sortBy.p === p ? (sortBy.dir === 1 ? 'ascending' : 'descending') : undefined}
                          className={cn('sticky z-20 h-28 w-14 min-w-14 border-b border-l bg-muted align-bottom', groups ? 'top-6' : 'top-0')}
                        >
                          <button
                            type="button"
                            title={`${meta.params[p].label} (${unitLabel(meta.params[p].unit)}) — ordenar`}
                            onClick={() => setSortBy({ p, dir: sortBy.p === p ? ((-sortBy.dir) as 1 | -1) : -1 })}
                            className="mx-auto flex h-28 w-14 items-end justify-center pb-1 font-medium hover:text-primary"
                          >
                            <span className="line-clamp-1 max-h-26 [writing-mode:vertical-rl] rotate-180 text-left">{meta.params[p].label}</span>
                          </button>
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {rows.map(({ row, map }) => {
                      const st = meta.stations[row.s]
                      return (
                        <tr key={row.s}>
                          <th scope="row" className="sticky left-0 z-10 h-8 max-w-[220px] border-b bg-card px-2 text-left font-normal">
                            <span className="block truncate" title={`${st.n} (${st.id})`}>
                              {st.n}
                            </span>
                          </th>
                          {columns.map((p) => {
                            const c = map.get(p)
                            if (!c) return <td key={p} className="h-8 border-b border-l bg-card" aria-label="Sin información" />
                            const b = colored && c.pct != null ? bucket(c.pct) : null
                            const insufficient = colored && c.pct == null && c.latestV != null
                            return (
                              <td key={p} className="h-8 border-b border-l p-0">
                                <button
                                  type="button"
                                  onClick={() => setSel({ row, cell: c })}
                                  title={`${st.n} · ${meta.params[p].label}\nÚltima: ${c.latestV != null ? formatReading(c.latestV, c.latestC) : '—'} ${unitLabel(meta.params[p].unit)}${c.latestT != null ? ` (${formatShortDay(c.latestT)})` : ''}\n${c.pct != null ? `Percentil histórico: P${Math.round(c.pct)} (${b?.label})` : c.latestC ? 'Resultado bajo/sobre límite analítico' : `Historial insuficiente (${c.refN} antecedentes)`}\nMediana histórica: ${formatStat(c.refMedian)} · ${c.n} mediciones`}
                                  className={cn(
                                    'flex h-8 w-14 items-center justify-center tabular-nums hover:outline-2 hover:outline-foreground focus-visible:outline-2 focus-visible:outline-ring',
                                    insufficient && 'bg-[repeating-linear-gradient(45deg,var(--heat-mid),var(--heat-mid)_3px,var(--card)_3px,var(--card)_6px)]',
                                  )}
                                  style={b ? { background: b.bg, color: b.fg } : colored ? undefined : { background: 'var(--card)' }}
                                >
                                  {cellText(c, metric)}
                                </button>
                              </td>
                            )
                          })}
                        </tr>
                      )
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </ChartFrame>
        )}
        {data && (
          <p className="text-xs text-muted-foreground">
            {formatInt(rows.length)} estaciones · {formatInt(columns.length)} de {formatInt(allParams.length)} parámetros visibles. Haz clic en una
            celda para ver el detalle.
          </p>
        )}
        <Disclaimer />
      </div>
      {sel && <CellPanel meta={meta} filters={filters} sel={sel} onClose={() => setSel(null)} onShowOnMap={onShowOnMap} />}
    </Panel>
  )
}

function Legend({ colored, metric }: { colored: boolean; metric: Metric }) {
  if (!colored)
    return (
      <Notice>
        Esta métrica se muestra en las unidades de cada parámetro, sin color, porque no es comparable entre columnas. Usa &quot;Percentil de la
        última&quot; para ver patrones.
      </Notice>
    )
  const items = [
    { pct: 5, range: '< P10' },
    { pct: 15, range: 'P10–P25' },
    { pct: 50, range: 'P25–P75' },
    { pct: 80, range: 'P75–P90' },
    { pct: 95, range: '> P90' },
  ]
  return (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5 text-xs" aria-label="Leyenda del mapa de calor">
      <span className="text-muted-foreground">
        Color según la posición de la última medición en su historia{metric !== 'pct' ? ' (el texto muestra la métrica elegida)' : ''}:
      </span>
      {items.map((i) => {
        const b = bucket(i.pct)
        return (
          <span key={i.range} className="flex items-center gap-1">
            <span className="h-3 w-5 rounded-sm border" style={{ background: b.bg }} aria-hidden />
            {b.label} ({i.range})
          </span>
        )
      })}
      <span className="flex items-center gap-1">
        <span className="h-3 w-5 rounded-sm border bg-[repeating-linear-gradient(45deg,var(--heat-mid),var(--heat-mid)_3px,var(--card)_3px,var(--card)_6px)]" aria-hidden />
        Historial insuficiente o bajo/sobre límite
      </span>
      <span className="flex items-center gap-1">
        <span className="h-3 w-5 rounded-sm border bg-card" aria-hidden />
        Sin información
      </span>
    </div>
  )
}

function CellPanel({
  meta,
  filters,
  sel,
  onClose,
  onShowOnMap,
}: {
  meta: Meta
  filters: AnalysisFilters
  sel: { row: HeatRow; cell: HeatCell }
  onClose: () => void
  onShowOnMap: (id: string) => void
}) {
  const st = meta.stations[sel.row.s]
  const pm = meta.params[sel.cell.p]
  const unit = unitLabel(pm.unit)
  const c = sel.cell
  const { data: obs } = useQuery('series', { station: sel.row.s, param: sel.cell.p }, 'heat-series')
  const [records, setRecords] = useState(false)
  const domain: [number, number] = obs?.length ? [obs[0].t - 5, obs[obs.length - 1].t + 5] : [meta.range.min, meta.range.max]
  const stats: [string, string][] = [
    ['Última medición', c.latestV != null ? `${formatReading(c.latestV, c.latestC)} ${unit}` : '—'],
    ['Fecha', c.latestT != null ? formatShortDay(c.latestT) : '—'],
    ['Percentil histórico', c.pct != null ? `P${Math.round(c.pct)}` : c.latestC ? 'No aplica (límite analítico)' : `Insuficiente (${c.refN} antecedentes)`],
    ['Mediana histórica previa', `${formatStat(c.refMedian)} ${unit}`],
    ['Diferencia con la mediana', c.devAbs != null ? `${c.devAbs > 0 ? '+' : ''}${formatStat(c.devAbs)} ${unit}` : '—'],
    ['Mediana del período', `${formatStat(c.median)} ${unit}`],
    ['Promedio del período', `${formatStat(c.mean)} ${unit}`],
    ['Máximo del período', `${formatStat(c.max)} ${unit}`],
    ['Registros', `${formatInt(c.n)} (${formatInt(c.nq)} cuantificados)`],
  ]
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="top-0 right-0 left-auto h-dvh max-h-dvh w-full max-w-[min(100vw,520px)] translate-x-0 translate-y-0 overflow-y-auto rounded-none sm:max-w-[520px]">
        <DialogHeader>
          <DialogTitle>{pm.label}</DialogTitle>
          <DialogDescription>
            {st.n} · {st.id} · {st.b}
          </DialogDescription>
        </DialogHeader>
        <dl className="grid grid-cols-2 gap-x-4 gap-y-2 text-sm">
          {stats.map(([k, v]) => (
            <div key={k}>
              <dt className="text-xs text-muted-foreground">{k}</dt>
              <dd className="tabular-nums">{v}</dd>
            </div>
          ))}
        </dl>
        {obs ? (
          <SeriesChart ariaLabel={`Evolución de ${pm.label} en ${st.n}`} series={[{ key: 'a', label: st.n, color: 'var(--series-1)', obs }]} unit={unit} height={220} domain={domain} bands={null} compact />
        ) : (
          <Loading />
        )}
        <div className="flex flex-wrap gap-2">
          <SmallButton onClick={() => setRecords(true)}>
            <BarChart3 className="size-3.5" aria-hidden />
            Ver registros
          </SmallButton>
          {st.loc && st.x != null && (
            <SmallButton
              onClick={() => {
                onClose()
                onShowOnMap(st.id)
              }}
            >
              <MapPin className="size-3.5" aria-hidden />
              Ver en el mapa
            </SmallButton>
          )}
        </div>
        <Disclaimer />
        {records && (
          <RecordsDialog
            open
            onOpenChange={setRecords}
            meta={meta}
            scope={{ stations: [sel.row.s], params: [sel.cell.p], from: -1e7, to: 1e7 }}
            filters={filters}
            title={`${pm.label} — ${st.n}`}
          />
        )}
      </DialogContent>
    </Dialog>
  )
}
