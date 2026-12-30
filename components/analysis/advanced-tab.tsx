'use client'

import { useMemo, useState } from 'react'
import { ArrowDownUp, ChevronLeft, ChevronRight } from 'lucide-react'
import { useQuery } from '@/lib/analysis/client'
import { downloadAnalysisCsv, downloadXlsx } from '@/lib/analysis/export'
import { paramKind, resolveScope, unitLabel } from '@/lib/analysis/scope'
import type { AnalysisFilters, AnomalyRow, CoverageGroup, DescribeRow, Scope } from '@/lib/analysis/types'
import { DEFAULT_ANOMALY_CONFIG, METHOD_LABEL, type AnomalyConfig } from '@/lib/stats/anomalies'
import { describeSorted, sortedFinite } from '@/lib/stats/core'
import { isQuantified } from '@/lib/stats/series'
import { formatInt, formatShortDay, formatStat, isoDay, normalize } from '@/lib/format'
import type { Meta } from '@/lib/types'
import { cn } from '@/lib/utils'
import { BoxPlot } from './box-plot'
import { Ecdf, Histogram } from './distribution-charts'
import { HeatmapSection } from './heatmap-tab'
import { Overview } from './summary-tab'
import { RecordsDialog } from './records-dialog'
import { SeriesChart } from './series-chart'
import { ChartFrame, Check, Disclaimer, Empty, ExportButton, Loading, Notice, Panel, Segmented, SmallButton, seriesColor, SERIES_SHAPES } from './shared'

type Section = 'anomalias' | 'descriptiva' | 'cobertura' | 'graficos' | 'tendencias' | 'calor' | 'general'
const SECTIONS: { value: Section; label: string }[] = [
  { value: 'anomalias', label: 'Fuera del comportamiento histórico' },
  { value: 'descriptiva', label: 'Estadística descriptiva' },
  { value: 'cobertura', label: 'Cobertura' },
  { value: 'graficos', label: 'Visualizaciones' },
  { value: 'tendencias', label: 'Tendencias' },
  { value: 'calor', label: 'Mapa de calor' },
  { value: 'general', label: 'Resumen de cobertura' },
]

type Props = { meta: Meta; filters: AnalysisFilters }

export function AdvancedTab({ meta, filters, onShowOnMap }: Props & { onShowOnMap: (id: string) => void }) {
  const [section, setSection] = useState<Section>('anomalias')
  return (
    <div className="flex flex-col gap-4">
      <nav aria-label="Secciones del análisis avanzado" className="overflow-x-auto">
        <Segmented label="Sección" value={section} onChange={setSection} options={SECTIONS} />
      </nav>
      {section === 'anomalias' && <Anomalies meta={meta} filters={filters} />}
      {section === 'descriptiva' && <Descriptive meta={meta} filters={filters} />}
      {section === 'cobertura' && <Coverage meta={meta} filters={filters} />}
      {section === 'graficos' && <Charts meta={meta} filters={filters} />}
      {section === 'tendencias' && <Trends meta={meta} filters={filters} />}
      {section === 'calor' && <HeatmapSection meta={meta} filters={filters} onShowOnMap={onShowOnMap} />}
      {section === 'general' && <Overview meta={meta} filters={filters} />}
    </div>
  )
}

/* ---------------- Tabla paginada genérica ---------------- */

type Col<T> = { key: string; label: string; get: (r: T) => string | number | null; num?: boolean; render?: (r: T) => React.ReactNode }

function DataTable<T>({
  rows,
  cols,
  hiddenCols,
  groupBy,
  pageSize = 50,
  rowKey,
  caption,
}: {
  rows: T[]
  cols: Col<T>[]
  hiddenCols?: Set<string>
  groupBy?: ((r: T) => string) | null
  pageSize?: number
  rowKey: (r: T, i: number) => string
  caption: string
}) {
  const [sort, setSort] = useState<{ k: string; dir: 1 | -1 } | null>(null)
  const [page, setPage] = useState(0)
  const visibleCols = cols.filter((c) => !hiddenCols?.has(c.key))
  const sorted = useMemo(() => {
    const out = rows.slice()
    const col = sort ? cols.find((c) => c.key === sort.k) : null
    out.sort((a, b) => {
      if (groupBy) {
        const g = groupBy(a).localeCompare(groupBy(b), 'es')
        if (g) return g
      }
      if (!col || !sort) return 0
      const va = col.get(a)
      const vb = col.get(b)
      if (va == null) return 1
      if (vb == null) return -1
      return (typeof va === 'number' && typeof vb === 'number' ? va - vb : String(va).localeCompare(String(vb), 'es')) * sort.dir
    })
    return out
  }, [rows, cols, sort, groupBy])
  const pages = Math.max(1, Math.ceil(sorted.length / pageSize))
  const p = Math.min(page, pages - 1)
  const slice = sorted.slice(p * pageSize, (p + 1) * pageSize)
  let lastGroup: string | null = null
  return (
    <div className="flex flex-col gap-2">
      <div className="max-h-[560px] overflow-auto rounded-md border" tabIndex={0} aria-label={`${caption} (desplazable)`}>
        <table className="w-full min-w-max text-xs">
          <caption className="sr-only">{caption}</caption>
          <thead className="sticky top-0 z-10 bg-muted">
            <tr>
              {visibleCols.map((c) => (
                <th
                  key={c.key}
                  scope="col"
                  aria-sort={sort?.k === c.key ? (sort.dir === 1 ? 'ascending' : 'descending') : undefined}
                  className={cn('whitespace-nowrap border-b px-2 py-2 font-medium', c.num ? 'text-right' : 'text-left')}
                >
                  <button
                    type="button"
                    onClick={() => setSort({ k: c.key, dir: sort?.k === c.key ? ((-sort.dir) as 1 | -1) : c.num ? -1 : 1 })}
                    className="inline-flex items-center gap-1 hover:text-primary"
                  >
                    {c.label}
                    <ArrowDownUp className="size-3 opacity-50" aria-hidden />
                  </button>
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {slice.flatMap((r, i) => {
              const out: React.ReactNode[] = []
              const g = groupBy ? groupBy(r) : null
              if (g != null && g !== lastGroup) {
                lastGroup = g
                out.push(
                  <tr key={`g-${g}-${i}`} className="bg-secondary">
                    <th colSpan={visibleCols.length} scope="rowgroup" className="px-2 py-1.5 text-left font-semibold text-secondary-foreground">
                      {g}
                    </th>
                  </tr>,
                )
              }
              out.push(
                <tr key={rowKey(r, i)} className="border-b last:border-0 hover:bg-muted/50">
                  {visibleCols.map((c) => (
                    <td key={c.key} className={cn('whitespace-nowrap px-2 py-1.5', c.num && 'text-right tabular-nums')}>
                      {c.render ? c.render(r) : c.num ? formatStat(c.get(r) as number | null) : (c.get(r) ?? '—')}
                    </td>
                  ))}
                </tr>,
              )
              return out
            })}
          </tbody>
        </table>
      </div>
      <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-muted-foreground">
        <span>
          {formatInt(sorted.length)} filas · página {p + 1} de {pages}
        </span>
        <div className="flex gap-1">
          <SmallButton onClick={() => setPage(Math.max(0, p - 1))} disabled={p === 0} aria-label="Página anterior">
            <ChevronLeft className="size-3.5" aria-hidden />
          </SmallButton>
          <SmallButton onClick={() => setPage(Math.min(pages - 1, p + 1))} disabled={p >= pages - 1} aria-label="Página siguiente">
            <ChevronRight className="size-3.5" aria-hidden />
          </SmallButton>
        </div>
      </div>
    </div>
  )
}

/* ---------------- Anomalías ---------------- */

function Anomalies({ meta, filters }: Props) {
  const [config, setConfig] = useState<AnomalyConfig>(DEFAULT_ANOMALY_CONFIG)
  const scope = useMemo(() => ({ ...resolveScope(meta, filters, { allParams: filters.param == null }), config }), [meta, filters, config])
  const { data, isLoading, isValidating } = useQuery('anomalies', scope, 'anomalies')
  const [records, setRecords] = useState<AnomalyRow | null>(null)
  const st = (r: AnomalyRow) => meta.stations[r.s]
  const pm = (r: AnomalyRow) => meta.params[r.p]

  const cols: Col<AnomalyRow>[] = [
    { key: 'fecha', label: 'Fecha', get: (r) => r.t, render: (r) => formatShortDay(r.t) },
    { key: 'est', label: 'Estación', get: (r) => st(r).n },
    { key: 'par', label: 'Parámetro', get: (r) => pm(r).label },
    { key: 'v', label: 'Valor observado', get: (r) => r.v, num: true },
    { key: 'u', label: 'Unidad', get: (r) => unitLabel(pm(r).unit) },
    { key: 'med', label: 'Mediana histórica', get: (r) => r.ref.median, num: true },
    { key: 'rng', label: 'Rango histórico', get: (r) => r.ref.max - r.ref.min, render: (r) => `${formatStat(r.ref.min)} – ${formatStat(r.ref.max)}` },
    { key: 'dir', label: 'Sentido', get: (r) => (r.direction === 'high' ? 'Superior' : 'Inferior') },
    { key: 'met', label: 'Método de detección', get: (r) => r.methods.map((m) => METHOD_LABEL[m]).join(' · ') },
    { key: 'n', label: 'Antecedentes', get: (r) => r.ref.n, render: (r) => formatInt(r.ref.n), num: true },
    {
      key: 'ver',
      label: 'Detalle',
      get: () => null,
      render: (r) => (
        <button type="button" onClick={() => setRecords(r)} className="font-medium text-primary hover:underline">
          Registros
        </button>
      ),
    },
  ]

  const exportCsv = () =>
    data &&
    downloadAnalysisCsv(
      'mediciones-fuera-de-comportamiento-historico.csv',
      'Mediciones fuera del comportamiento histórico',
      meta,
      filters,
      ['Fecha', 'Código', 'Estación', 'Parámetro', 'Unidad', 'Valor observado', 'Mediana histórica', 'Mínimo histórico', 'Máximo histórico', 'Q1', 'Q3', 'MAD', 'Z modificada', 'Sentido', 'Métodos', 'Antecedentes'],
      data.rows.map((r) => [
        isoDay(r.t),
        st(r).id,
        st(r).n,
        pm(r).label,
        unitLabel(pm(r).unit),
        r.v,
        r.ref.median,
        r.ref.min,
        r.ref.max,
        r.ref.q1,
        r.ref.q3,
        r.ref.mad,
        r.modZ,
        r.direction === 'high' ? 'Superior' : 'Inferior',
        r.methods.map((m) => METHOD_LABEL[m]).join(' | '),
        r.ref.n,
      ]),
      [["Criterios de detección", `mínimo ${config.minN} antecedentes; IQR ${config.iqr ? `k=${config.iqrK}` : 'no'}; MAD ${config.mad ? `|Z|>${config.madThreshold}` : 'no'}; P5/P95 ${config.percentiles ? 'sí' : 'no'}; extremos ${config.extremes ? 'sí' : 'no'}; cambio abrupto ${config.abrupt ? 'sí' : 'no'}.`]],
    )

  return (
    <Panel
      title="Mediciones fuera del comportamiento histórico"
      description="Cada medición se compara solo con las mediciones cuantificadas anteriores de su misma serie (estación + parámetro). No se eliminan ni corrigen valores."
      actions={data?.rows.length ? <ExportButton onClick={exportCsv} /> : undefined}
    >
      <fieldset className="mb-3 flex flex-wrap items-center gap-x-4 gap-y-2 rounded-md border p-3">
        <legend className="px-1 text-xs font-medium text-muted-foreground">Criterios de detección</legend>
        <Check checked={config.extremes} onChange={(v) => setConfig({ ...config, extremes: v })}>
          Nuevos máximos y mínimos
        </Check>
        <Check checked={config.iqr} onChange={(v) => setConfig({ ...config, iqr: v })}>
          IQR (Q1 − 1,5×IQR / Q3 + 1,5×IQR)
        </Check>
        <Check checked={config.mad} onChange={(v) => setConfig({ ...config, mad: v })}>
          MAD (|Z modificada| {'>'} 3,5)
        </Check>
        <Check checked={config.percentiles} onChange={(v) => setConfig({ ...config, percentiles: v })}>
          Percentiles extremos ({'<'} P5 o {'>'} P95)
        </Check>
        <Check checked={config.abrupt} onChange={(v) => setConfig({ ...config, abrupt: v })}>
          Cambios abruptos
        </Check>
        <label className="flex items-center gap-2 text-xs">
          Mínimo de antecedentes
          <input
            type="number"
            min={5}
            max={500}
            value={config.minN}
            onChange={(e) => setConfig({ ...config, minN: Math.max(5, Math.min(500, Number(e.target.value) || 20)) })}
            className="h-8 w-16 rounded-md border border-input bg-card px-2 text-sm"
          />
        </label>
      </fieldset>
      {isLoading || !data ? (
        <Loading label="Evaluando series…" />
      ) : !data.rows.length ? (
        <Empty title="No se encontraron mediciones fuera del comportamiento histórico con los criterios elegidos.">
          Se evaluaron {formatInt(data.evaluatedSeries)} series.
        </Empty>
      ) : (
        <div className={cn('flex flex-col gap-2', isValidating && 'opacity-70')}>
          <p className="text-xs text-muted-foreground">
            {formatInt(data.rows.length)} mediciones identificadas en {formatInt(data.evaluatedSeries)} series evaluadas.
            {data.truncated && ' Se muestran las más recientes; acota los filtros para ver todas.'} Los cambios abruptos comparan con la medición
            anterior (más de 10 veces o menos de una décima parte, y fuera del rango histórico).
          </p>
          <DataTable rows={data.rows} cols={cols} rowKey={(r) => `${r.s}-${r.p}-${r.t}`} caption="Mediciones fuera del comportamiento histórico" />
        </div>
      )}
      <div className="mt-3">
        <Disclaimer />
      </div>
      {records && (
        <RecordsDialog
          open
          onOpenChange={(o) => !o && setRecords(null)}
          meta={meta}
          scope={{ stations: [records.s], params: [records.p], from: -1e7, to: records.t + 1 }}
          filters={filters}
          title={`Antecedentes — ${pm(records).label}, ${st(records).n}`}
          description="Incluye la medición evaluada (la más reciente) y todas las anteriores usadas como referencia."
        />
      )}
    </Panel>
  )
}

/* ---------------- Estadística descriptiva ---------------- */

type DescCol = Col<DescribeRow>

function Descriptive({ meta, filters }: Props) {
  const scope = useMemo(() => resolveScope(meta, filters, { allParams: filters.param == null }), [meta, filters])
  const { data, isLoading } = useQuery('describe', scope, 'describe')
  const [group, setGroup] = useState<'none' | 'origin' | 'station' | 'param'>('none')
  const [q, setQ] = useState('')
  const [hidden, setHidden] = useState<Set<string>>(new Set(['p90', 'iqr']))
  const [records, setRecords] = useState<DescribeRow | null>(null)
  const origin = (r: DescribeRow) => meta.origins.find((o) => o.id === meta.stations[r.s].o)?.label ?? meta.stations[r.s].o

  const cols: DescCol[] = [
    { key: 'est', label: 'Estación', get: (r) => meta.stations[r.s].n },
    { key: 'org', label: 'Organismo', get: origin },
    { key: 'par', label: 'Parámetro', get: (r) => meta.params[r.p].label },
    { key: 'u', label: 'Unidad', get: (r) => unitLabel(meta.params[r.p].unit) },
    { key: 'total', label: 'Registros', get: (r) => r.total, num: true, render: (r) => formatInt(r.total) },
    {
      key: 'used',
      label: 'Utilizados',
      get: (r) => r.used,
      num: true,
      render: (r) => (
        <button type="button" onClick={() => setRecords(r)} className="text-primary hover:underline" title="Ver registros">
          {formatInt(r.used)}
        </button>
      ),
    },
    { key: 'cens', label: 'Bajo/sobre límite', get: (r) => r.below + r.above, num: true, render: (r) => formatInt(r.below + r.above) },
    { key: 'min', label: 'Mínimo', get: (r) => r.d?.min ?? null, num: true },
    { key: 'p5', label: 'P5', get: (r) => r.d?.p5 ?? null, num: true },
    { key: 'p25', label: 'P25', get: (r) => r.d?.p25 ?? null, num: true },
    { key: 'p50', label: 'Mediana', get: (r) => r.d?.p50 ?? null, num: true },
    { key: 'mean', label: 'Media', get: (r) => r.d?.mean ?? null, num: true },
    { key: 'p75', label: 'P75', get: (r) => r.d?.p75 ?? null, num: true },
    { key: 'p90', label: 'P90', get: (r) => r.d?.p90 ?? null, num: true },
    { key: 'p95', label: 'P95', get: (r) => r.d?.p95 ?? null, num: true },
    { key: 'max', label: 'Máximo', get: (r) => r.d?.max ?? null, num: true },
    { key: 'sd', label: 'Desv. estándar', get: (r) => r.d?.sd ?? null, num: true },
    { key: 'iqr', label: 'IQR', get: (r) => r.d?.iqr ?? null, num: true },
  ]

  const rows = useMemo(() => {
    const n = normalize(q)
    return (data ?? []).filter((r) => !n || normalize(`${meta.stations[r.s].n} ${meta.stations[r.s].id} ${meta.params[r.p].label}`).includes(n))
  }, [data, q, meta])

  const groupFn =
    group === 'none'
      ? null
      : group === 'origin'
        ? origin
        : group === 'station'
          ? (r: DescribeRow) => `${meta.stations[r.s].n} (${meta.stations[r.s].id})`
          : (r: DescribeRow) => `${meta.params[r.p].label} (${unitLabel(meta.params[r.p].unit)})`

  const visible = cols.filter((c) => !hidden.has(c.key))
  const exportRows = () =>
    rows.map((r) => [meta.stations[r.s].id, ...visible.map((c) => (c.key === 'used' || c.key === 'total' || c.key === 'cens' ? c.get(r) : c.get(r)))])
  const header = ['Código', ...visible.map((c) => c.label)]
  const censoredShare = rows.reduce((a, r) => a + r.below + r.above, 0) / Math.max(1, rows.reduce((a, r) => a + r.total, 0))

  return (
    <Panel
      title="Estadística descriptiva"
      description="Una fila por serie (estación + parámetro). Los resultados bajo/sobre límite analítico se cuentan aparte y no participan de los estadísticos."
      actions={
        rows.length ? (
          <>
            <ExportButton onClick={() => downloadAnalysisCsv('estadistica-descriptiva.csv', 'Estadística descriptiva', meta, filters, header, exportRows())} />
            <ExportButton label="Excel" onClick={() => void downloadXlsx('estadistica-descriptiva.xlsx', 'Estadística', meta, filters, header, exportRows())} />
          </>
        ) : undefined
      }
    >
      <div className="mb-3 flex flex-wrap items-end gap-3">
        <label className="flex flex-col gap-1 text-xs font-medium text-muted-foreground">
          Filtrar filas
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Estación, código o parámetro" className="h-9 w-60 rounded-md border border-input bg-card px-2 text-sm text-foreground" />
        </label>
        <label className="flex flex-col gap-1 text-xs font-medium text-muted-foreground">
          Agrupar por
          <select value={group} onChange={(e) => setGroup(e.target.value as typeof group)} className="h-9 rounded-md border border-input bg-card px-2 text-sm text-foreground">
            <option value="none">Sin agrupar</option>
            <option value="origin">Organismo</option>
            <option value="station">Estación</option>
            <option value="param">Parámetro</option>
          </select>
        </label>
        <details className="relative">
          <summary className="flex h-9 cursor-pointer list-none items-center rounded-md border border-input bg-card px-3 text-sm">Columnas visibles</summary>
          <div className="absolute z-20 mt-1 grid w-64 grid-cols-2 gap-1 rounded-md border bg-popover p-2 shadow-sm">
            {cols.map((c) => (
              <Check
                key={c.key}
                checked={!hidden.has(c.key)}
                onChange={(v) => {
                  const n = new Set(hidden)
                  if (v) n.delete(c.key)
                  else n.add(c.key)
                  setHidden(n)
                }}
              >
                {c.label}
              </Check>
            ))}
          </div>
        </details>
      </div>
      {isLoading || !data ? (
        <Loading />
      ) : !rows.length ? (
        <Empty title="No hay series con los filtros aplicados." />
      ) : (
        <>
          {censoredShare > 0.2 && (
            <div className="mb-2">
              <Notice tone="warn">
                {Math.round(censoredShare * 100)} % de los resultados están bajo o sobre límite analítico. Al excluirlos, la mediana y la media pueden
                sobrestimar (o subestimar) los valores reales.
              </Notice>
            </div>
          )}
          <DataTable rows={rows} cols={cols} hiddenCols={hidden} groupBy={groupFn} rowKey={(r) => `${r.s}-${r.p}`} caption="Estadística descriptiva por serie" />
          <p className="mt-2 text-xs text-muted-foreground">
            Percentiles por interpolación lineal en la posición (n − 1) × p. Desviación estándar muestral (n − 1); requiere al menos dos valores.
          </p>
        </>
      )}
      {records && (
        <RecordsDialog
          open
          onOpenChange={(o) => !o && setRecords(null)}
          meta={meta}
          scope={{ stations: [records.s], params: [records.p], from: scope.from, to: scope.to }}
          filters={filters}
          title={`${meta.params[records.p].label} — ${meta.stations[records.s].n}`}
        />
      )}
    </Panel>
  )
}

/* ---------------- Cobertura ---------------- */

function Coverage({ meta, filters }: Props) {
  const [group, setGroup] = useState<CoverageGroup>('origin')
  const base = useMemo(() => resolveScope(meta, filters, { allParams: filters.param == null }), [meta, filters])
  const scope = useMemo(() => ({ ...base, group }), [base, group])
  const { data, isLoading } = useQuery('coverage', scope, 'coverage')
  const label = (k: string) =>
    group === 'origin' ? (meta.origins.find((o) => o.id === k)?.label ?? k) : group === 'station' ? `${meta.stations[Number(k)].n} (${meta.stations[Number(k)].id})` : k
  type R = NonNullable<typeof data>[number]
  const cols: Col<R>[] = [
    { key: 'k', label: group === 'origin' ? 'Organismo' : group === 'station' ? 'Estación' : 'Año', get: (r) => (group === 'year' ? Number(r.key) : label(r.key)), render: (r) => label(r.key) },
    { key: 'first', label: 'Primera medición', get: (r) => r.first, render: (r) => (r.first != null ? formatShortDay(r.first) : '—') },
    { key: 'last', label: 'Última medición', get: (r) => r.last, render: (r) => (r.last != null ? formatShortDay(r.last) : '—') },
    { key: 'st', label: 'Estaciones únicas', get: (r) => r.stations, num: true, render: (r) => formatInt(r.stations) },
    { key: 'camp', label: 'Muestreos (estación + fecha)', get: (r) => r.campaigns, num: true, render: (r) => formatInt(r.campaigns) },
    { key: 'total', label: 'Total de resultados', get: (r) => r.total, num: true, render: (r) => formatInt(r.total) },
    { key: 'q', label: 'Cuantificados', get: (r) => r.quantified, num: true, render: (r) => formatInt(r.quantified) },
    { key: 'b', label: 'Bajo límite', get: (r) => r.below, num: true, render: (r) => formatInt(r.below) },
    { key: 'a', label: 'Sobre límite', get: (r) => r.above, num: true, render: (r) => formatInt(r.above) },
    { key: 'ni', label: 'Sin información suficiente', get: (r) => r.noInfo, num: true, render: (r) => formatInt(r.noInfo) },
  ]
  const header = cols.map((c) => c.label)
  const rowsOut = () =>
    (data ?? []).map((r) => [label(r.key), r.first != null ? isoDay(r.first) : '', r.last != null ? isoDay(r.last) : '', r.stations, r.campaigns, r.total, r.quantified, r.below, r.above, r.noInfo])
  return (
    <Panel
      title="Cobertura de la información"
      description="La fuente no incluye un identificador de muestra; los muestreos se aproximan como combinaciones únicas de estación y fecha-hora."
      actions={data?.length ? <ExportButton onClick={() => downloadAnalysisCsv('cobertura.csv', 'Cobertura de la información', meta, filters, header, rowsOut())} /> : undefined}
    >
      <div className="mb-3">
        <Segmented
          label="Agrupar por"
          value={group}
          onChange={setGroup}
          options={[
            { value: 'origin', label: 'Organismo' },
            { value: 'station', label: 'Estación' },
            { value: 'year', label: 'Año' },
          ]}
        />
      </div>
      {isLoading || !data ? <Loading /> : !data.length ? <Empty title="Sin registros." /> : <DataTable rows={data} cols={cols} rowKey={(r) => r.key} caption="Cobertura" />}
    </Panel>
  )
}

/* ---------------- Visualizaciones especializadas ---------------- */

type ChartKind = 'scatter' | 'hist' | 'box' | 'ecdf' | 'years' | 'small'

function Charts({ meta, filters }: Props) {
  const [kind, setKind] = useState<ChartKind>('scatter')
  const [log, setLog] = useState(false)
  const param = filters.param
  const base = useMemo(() => resolveScope(meta, filters), [meta, filters])
  const stations = base.stations
  const payload = useMemo(() => (param != null && stations.length ? { stations: stations.slice(0, 40), param } : null), [stations, param])
  const { data, isLoading } = useQuery('multi', payload, 'adv-charts')

  if (param == null) return <Notice>Selecciona un parámetro en la barra de filtros para ver las visualizaciones especializadas.</Notice>
  const pm = meta.params[param]
  const unit = unitLabel(pm.unit)
  const canLog = paramKind(pm) === 'ratio'

  const series = (data ?? [])
    .map(({ s, obs }, k) => ({ s, obs: obs.filter((o) => o.t >= base.from && o.t < base.to), color: seriesColor(k), shape: SERIES_SHAPES[k % SERIES_SHAPES.length] }))
    .filter((x) => x.obs.length)
  const values = series.flatMap((x) => x.obs.filter(isQuantified).map((o) => o.v as number))
  const domain: [number, number] = values.length
    ? [Math.min(...series.map((x) => x.obs[0].t)) - 5, Math.max(...series.map((x) => x.obs[x.obs.length - 1].t)) + 5]
    : [meta.range.min, meta.range.max]
  const byYear = new Map<number, number[]>()
  for (const x of series) for (const o of x.obs) if (isQuantified(o)) {
    const y = new Date(o.t * 864e5).getUTCFullYear()
    byYear.set(y, [...(byYear.get(y) ?? []), o.v as number])
  }
  const useLog = log && canLog

  return (
    <Panel title={`Visualizaciones — ${pm.label}`} description={`${formatInt(series.length)} estaciones con datos en el período${stations.length > 40 ? ' (máximo 40 estaciones)' : ''} · ${formatInt(values.length)} valores cuantificados.`}>
      <div className="mb-3 flex flex-wrap items-center gap-3">
        <Segmented
          label="Tipo de gráfico"
          value={kind}
          onChange={setKind}
          options={[
            { value: 'scatter', label: 'Dispersión temporal' },
            { value: 'hist', label: 'Histograma' },
            { value: 'box', label: 'Caja por estación' },
            { value: 'ecdf', label: 'Distribución acumulada' },
            { value: 'years', label: 'Comparación por año' },
            { value: 'small', label: 'Evolución por estación' },
          ]}
        />
        {canLog ? (
          <Check checked={log} onChange={setLog}>
            Escala logarítmica
          </Check>
        ) : (
          <span className="text-xs text-muted-foreground">Escala logarítmica no aplicable a este parámetro.</span>
        )}
      </div>
      {isLoading || !data ? (
        <Loading />
      ) : !series.length ? (
        <Empty title="No hay mediciones en el período y estaciones filtradas." />
      ) : (
        <ChartFrame title={`${pm.label} (${unit})`} filename={`visualizacion-${kind}-${param}.png`}>
          {(full) => {
            const h = full ? 520 : 340
            switch (kind) {
              case 'scatter':
                return (
                  <SeriesChart
                    ariaLabel={`Dispersión temporal de ${pm.label}`}
                    series={series.map((x) => ({ key: String(x.s), label: meta.stations[x.s].n, color: x.color, shape: x.shape, obs: x.obs }))}
                    unit={unit}
                    height={h}
                    domain={domain}
                    bands={null}
                    connect={false}
                    highlightLatest={false}
                    log={useLog}
                  />
                )
              case 'hist':
                return <Histogram values={values} unit={unit} log={useLog} ariaLabel={`Histograma de ${pm.label}`} />
              case 'box':
                return (
                  <BoxPlot
                    ariaLabel={`Diagrama de caja de ${pm.label} por estación`}
                    unit={unit}
                    log={useLog}
                    items={series.map((x) => ({ key: String(x.s), label: meta.stations[x.s].n, color: x.color, d: describeSorted(sortedFinite(x.obs.filter(isQuantified).map((o) => o.v as number))) }))}
                  />
                )
              case 'ecdf':
                return (
                  <Ecdf
                    ariaLabel={`Distribución acumulada de ${pm.label}`}
                    unit={unit}
                    log={useLog}
                    groups={series.slice(0, 8).map((x) => ({ key: String(x.s), label: meta.stations[x.s].n, color: x.color, values: x.obs.filter(isQuantified).map((o) => o.v as number) }))}
                  />
                )
              case 'years':
                return (
                  <BoxPlot
                    ariaLabel={`Distribución anual de ${pm.label}`}
                    unit={unit}
                    log={useLog}
                    items={[...byYear.entries()].sort((a, b) => a[0] - b[0]).map(([y, v]) => ({ key: String(y), label: String(y), color: 'var(--series-1)', d: describeSorted(sortedFinite(v)) }))}
                  />
                )
              case 'small':
                return (
                  <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
                    {series.slice(0, 12).map((x) => (
                      <div key={x.s}>
                        <p className="mb-1 truncate text-xs font-medium">{meta.stations[x.s].n}</p>
                        <SeriesChart ariaLabel={`${pm.label} en ${meta.stations[x.s].n}`} series={[{ key: String(x.s), label: meta.stations[x.s].n, color: 'var(--series-1)', obs: x.obs }]} unit={unit} height={160} compact domain={domain} bands={null} log={useLog} />
                      </div>
                    ))}
                  </div>
                )
            }
          }}
        </ChartFrame>
      )}
      {kind === 'ecdf' && series.length > 8 && <p className="mt-2 text-xs text-muted-foreground">Se muestran las primeras 8 estaciones.</p>}
    </Panel>
  )
}

/* ---------------- Tendencias ---------------- */

const TREND_LABEL = {
  increasing: 'Creciente',
  decreasing: 'Decreciente',
  'not-significant': 'No significativa',
  insufficient: 'Datos insuficientes',
} as const

function Trends({ meta, filters }: Props) {
  const [run, setRun] = useState(false)
  const base = useMemo(() => resolveScope(meta, filters), [meta, filters])
  const payload = useMemo(
    () => (run && filters.param != null ? { stations: base.stations, param: filters.param, from: base.from, to: base.to, minDates: 8 } : null),
    [run, filters.param, base],
  )
  const { data, isLoading } = useQuery('trend', payload, 'trend')
  const [records, setRecords] = useState<number | null>(null)

  if (filters.param == null) return <Notice>Selecciona un parámetro en la barra de filtros para analizar tendencias.</Notice>
  const pm = meta.params[filters.param]
  const unit = unitLabel(pm.unit)
  type R = NonNullable<typeof data>[number]
  const cols: Col<R>[] = [
    { key: 'est', label: 'Estación', get: (r) => meta.stations[r.s].n },
    { key: 'st', label: 'Tendencia', get: (r) => TREND_LABEL[r.result.status], render: (r) => <span className={cn(r.result.status !== 'not-significant' && r.result.status !== 'insufficient' && 'font-semibold')}>{TREND_LABEL[r.result.status]}</span> },
    { key: 'slope', label: `Pendiente de Sen (${unit}/año)`, get: (r) => r.result.slopePerYear, num: true },
    { key: 'p', label: 'Valor p', get: (r) => r.result.mk?.p ?? null, num: true },
    { key: 's', label: 'S', get: (r) => r.result.mk?.S ?? null, num: true },
    { key: 'tau', label: 'Tau de Kendall', get: (r) => r.result.mk?.tau ?? null, num: true },
    { key: 'n', label: 'Fechas distintas', get: (r) => r.result.nDates, num: true, render: (r) => formatInt(r.result.nDates) },
    { key: 'per', label: 'Período', get: (r) => r.result.firstDay, render: (r) => (r.result.firstDay != null ? `${formatShortDay(r.result.firstDay)} – ${formatShortDay(r.result.lastDay as number)}` : '—') },
    { key: 'w', label: 'Advertencias', get: (r) => r.result.warnings.join(' ') || null },
    { key: 'ver', label: 'Detalle', get: () => null, render: (r) => <button type="button" className="font-medium text-primary hover:underline" onClick={() => setRecords(r.s)}>Registros</button> },
  ]
  const exportCsv = () =>
    data &&
    downloadAnalysisCsv(
      `tendencias-${filters.param}.csv`,
      `Tendencias (Mann-Kendall + Sen) — ${pm.label}`,
      meta,
      filters,
      ['Código', 'Estación', 'Tendencia', `Pendiente de Sen (${unit}/año)`, 'Valor p', 'S', 'Var(S) con corrección por empates', 'Z', 'Tau', 'Fechas distintas', 'Desde', 'Hasta', 'Advertencias'],
      data.map((r) => [
        meta.stations[r.s].id,
        meta.stations[r.s].n,
        TREND_LABEL[r.result.status],
        r.result.slopePerYear,
        r.result.mk?.p,
        r.result.mk?.S,
        r.result.mk?.varS,
        r.result.mk?.z,
        r.result.mk?.tau,
        r.result.nDates,
        r.result.firstDay != null ? isoDay(r.result.firstDay) : '',
        r.result.lastDay != null ? isoDay(r.result.lastDay) : '',
        r.result.warnings.join(' '),
      ]),
    )

  return (
    <Panel
      title={`Análisis de tendencias — ${pm.label}`}
      description="Prueba de Mann-Kendall bilateral (α = 0,05) con corrección por empates y pendiente de Sen, sobre medianas diarias de cada serie. Requiere al menos 8 fechas distintas."
      actions={data?.length ? <ExportButton onClick={exportCsv} /> : undefined}
    >
      <div className="flex flex-col gap-3">
        <Notice tone="warn">
          Una tendencia estadística no demuestra causas. El resultado puede verse afectado por tamaño muestral reducido, autocorrelación,
          estacionalidad y cambios en métodos de medición o laboratorios. Los resultados bajo/sobre límite analítico se excluyen.
        </Notice>
        {!run ? (
          <div>
            <SmallButton onClick={() => setRun(true)}>Calcular tendencias para {formatInt(base.stations.length)} estaciones</SmallButton>
          </div>
        ) : isLoading || !data ? (
          <Loading label="Calculando Mann-Kendall…" />
        ) : !data.length ? (
          <Empty title="Ninguna estación filtrada tiene mediciones de este parámetro en el período." />
        ) : (
          <DataTable rows={data} cols={cols} rowKey={(r) => String(r.s)} caption="Tendencias por estación" />
        )}
      </div>
      {records != null && (
        <RecordsDialog
          open
          onOpenChange={(o) => !o && setRecords(null)}
          meta={meta}
          scope={{ stations: [records], params: [filters.param], from: base.from, to: base.to } satisfies Scope}
          filters={filters}
          title={`${pm.label} — ${meta.stations[records].n}`}
        />
      )}
    </Panel>
  )
}
