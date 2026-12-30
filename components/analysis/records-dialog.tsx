'use client'

import { useMemo, useRef, useState, type ReactNode } from 'react'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { useQuery } from '@/lib/analysis/client'
import { downloadAnalysisCsv } from '@/lib/analysis/export'
import { unitLabel } from '@/lib/analysis/scope'
import type { AnalysisFilters, RecordRow, Scope } from '@/lib/analysis/types'
import { formatDateTime, formatInt, formatReading, isoDay, formatTime } from '@/lib/format'
import type { Meta } from '@/lib/types'
import { ExportButton, Loading, Notice } from './shared'

const STATUS = ['Cuantificado', 'Bajo límite analítico', 'Sobre límite analítico']
const statusOf = (r: RecordRow) => (r[3] == null ? 'Sin valor numérico' : STATUS[r[4]] ?? '—')

export const RECORD_LIMIT = 20000

/** Lista virtualizada de filas de altura fija (sin dependencias externas). */
export function VirtualRows<T>({
  rows,
  rowHeight = 34,
  height = 420,
  header,
  render,
  minWidth = 760,
  label,
}: {
  rows: T[]
  rowHeight?: number
  height?: number
  header: ReactNode
  render: (row: T, i: number) => ReactNode
  minWidth?: number
  label: string
}) {
  const ref = useRef<HTMLDivElement>(null)
  const [top, setTop] = useState(0)
  const overscan = 8
  const start = Math.max(0, Math.floor(top / rowHeight) - overscan)
  const end = Math.min(rows.length, Math.ceil((top + height) / rowHeight) + overscan)
  return (
    <div
      ref={ref}
      role="table"
      aria-label={label}
      aria-rowcount={rows.length + 1}
      tabIndex={0}
      onScroll={(e) => setTop(e.currentTarget.scrollTop)}
      className="relative overflow-auto rounded-md border focus-visible:outline-2 focus-visible:outline-ring"
      style={{ maxHeight: height + 36 }}
    >
      <div style={{ minWidth }}>
        <div role="rowgroup" className="sticky top-0 z-10 border-b bg-muted text-xs font-medium text-muted-foreground">
          {header}
        </div>
        <div role="rowgroup" style={{ height: rows.length * rowHeight, position: 'relative' }}>
          {rows.slice(start, end).map((r, k) => (
            <div key={start + k} style={{ position: 'absolute', top: (start + k) * rowHeight, left: 0, right: 0, height: rowHeight }}>
              {render(r, start + k)}
            </div>
          ))}
        </div>
      </div>
    </div>
  )
}

const COLS = 'grid grid-cols-[150px_minmax(160px,1.4fr)_minmax(120px,1fr)_minmax(140px,1.2fr)_100px_90px_140px] items-center gap-2 px-2'

/**
 * Trazabilidad: muestra los registros originales que participaron en un cálculo.
 * `series` restringe a pares estación-parámetro concretos.
 */
export function RecordsDialog({
  open,
  onOpenChange,
  meta,
  scope,
  series,
  filters,
  title,
  description,
}: {
  open: boolean
  onOpenChange: (o: boolean) => void
  meta: Meta
  scope: Scope
  series?: [number, number][]
  filters: AnalysisFilters | null
  title: string
  description?: string
}) {
  const payload = useMemo(() => (open ? { ...scope, limit: RECORD_LIMIT, series } : null), [open, scope, series])
  const { data, isLoading, error } = useQuery('records', payload, 'records')
  const originName = useMemo(() => new Map(meta.origins.map((o) => [o.id, o.label])), [meta])

  const exportCsv = () => {
    if (!data) return
    downloadAnalysisCsv(
      'mediciones-originales.csv',
      title,
      meta,
      filters,
      ['Fecha', 'Hora', 'Código estación', 'Estación', 'Organismo', 'Parámetro', 'Resultado original', 'Valor numérico', 'Unidad', 'Estado analítico'],
      data.rows.map((r) => {
        const st = meta.stations[r[1]]
        const p = meta.params[r[2]]
        return [
          isoDay(r[0]),
          formatTime(r[0]),
          st.id,
          st.n,
          originName.get(st.o) ?? st.o,
          p.label,
          r[3] == null ? (r[5] ?? '') : formatReading(r[3], r[4]),
          r[3],
          unitLabel(p.unit),
          statusOf(r),
        ]
      }),
    )
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-5xl">
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
          <DialogDescription>
            {description ?? 'Registros originales que participan en el cálculo, tal como fueron informados por la fuente.'}
          </DialogDescription>
        </DialogHeader>
        {error ? (
          <Notice tone="warn">No se pudieron obtener los registros. Intenta nuevamente.</Notice>
        ) : isLoading || !data ? (
          <Loading label="Cargando registros…" />
        ) : (
          <div className="flex flex-col gap-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="text-xs text-muted-foreground">
                {formatInt(data.total)} registros
                {data.truncated && ` (se muestran los ${formatInt(data.rows.length)} más recientes; acota los filtros para ver el resto)`}
              </p>
              <ExportButton onClick={exportCsv} label="Descargar CSV" />
            </div>
            <VirtualRows
              label={title}
              rows={data.rows}
              header={
                <div role="row" className={`${COLS} h-9`}>
                  {['Fecha y hora', 'Estación', 'Organismo', 'Parámetro', 'Resultado', 'Unidad', 'Estado analítico'].map((h) => (
                    <span role="columnheader" key={h}>
                      {h}
                    </span>
                  ))}
                </div>
              }
              render={(r) => {
                const st = meta.stations[r[1]]
                const p = meta.params[r[2]]
                return (
                  <div role="row" className={`${COLS} h-full border-b text-xs`}>
                    <span role="cell" className="tabular-nums">{formatDateTime(r[0])}</span>
                    <span role="cell" className="truncate" title={`${st.n} (${st.id})`}>
                      {st.n} <span className="text-muted-foreground">{st.id}</span>
                    </span>
                    <span role="cell" className="truncate" title={originName.get(st.o)}>
                      {originName.get(st.o) ?? st.o}
                    </span>
                    <span role="cell" className="truncate" title={p.label}>
                      {p.label}
                    </span>
                    <span role="cell" className="font-medium tabular-nums">{formatReading(r[3], r[4], r[5] ?? undefined)}</span>
                    <span role="cell" className="truncate">{unitLabel(p.unit)}</span>
                    <span role="cell" className="truncate text-muted-foreground">{statusOf(r)}</span>
                  </div>
                )
              }}
            />
            <p className="text-xs text-muted-foreground">
              La fuente no incluye un identificador de muestra; cada registro se identifica por estación, parámetro y fecha-hora.
            </p>
          </div>
        )}
      </DialogContent>
    </Dialog>
  )
}
