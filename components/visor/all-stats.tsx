'use client'

import { useMemo } from 'react'
import { ChevronRight } from 'lucide-react'
import { formatDay, formatInt, formatNumber, formatReading } from '@/lib/format'
import type { History, Meta, Row } from '@/lib/types'

type Props = {
  meta: Meta
  history: History
  cutoff: number
  /** parámetros que la estación realmente tiene */
  paramIds: number[]
  onSelect: (paramIdx: number) => void
}

const averageFmt = new Intl.NumberFormat('es-CL', { maximumFractionDigits: 2 })

type Card = {
  idx: number
  label: string
  unit: string
  group: string
  rows: Row[]
  values: number[]
  last: Row
}

function Sparkline({ rows, label }: { rows: Row[]; label: string }) {
  const pts = rows.filter((r) => r[1] != null) as [number, number, number, string?][]
  if (pts.length < 2) {
    return <div className="flex h-10 items-center text-[11px] text-muted-foreground">Sin tendencia</div>
  }
  const w = 120
  const h = 40
  const pad = 3
  const ts = pts.map((p) => p[0])
  const vs = pts.map((p) => p[1])
  const minT = Math.min(...ts)
  const maxT = Math.max(...ts)
  const minV = Math.min(...vs)
  const maxV = Math.max(...vs)
  const x = (t: number) => pad + ((t - minT) / (maxT - minT || 1)) * (w - pad * 2)
  const y = (v: number) => h - pad - ((v - minV) / (maxV - minV || 1)) * (h - pad * 2)
  const d = pts.map((p, i) => `${i ? 'L' : 'M'}${x(p[0]).toFixed(1)},${y(p[1]).toFixed(1)}`).join('')
  const lastPt = pts[pts.length - 1]
  return (
    <div className="relative h-10 w-full">
      <svg viewBox={`0 0 ${w} ${h}`} className="size-full" role="img" aria-label={`Tendencia de ${label}`} preserveAspectRatio="none">
        <path d={d} fill="none" className="stroke-primary" strokeWidth={1.25} strokeLinejoin="round" vectorEffect="non-scaling-stroke" />
      </svg>
      <span
        aria-hidden
        className="absolute size-1.5 -translate-x-1/2 -translate-y-1/2 rounded-full bg-primary"
        style={{ left: `${(x(lastPt[0]) / w) * 100}%`, top: `${(y(lastPt[1]) / h) * 100}%` }}
      />
    </div>
  )
}

export function AllStats({ meta, history, cutoff, paramIds, onSelect }: Props) {
  const groups = useMemo(() => {
    const byKey = new Map(history.p.map((p) => [p.k, p.r]))
    const map = new Map<string, Card[]>()
    for (const idx of paramIds) {
      const p = meta.params[idx]
      const rows = (byKey.get(idx) ?? []).filter((r) => r[0] >= cutoff)
      if (!rows.length) continue
      const values = rows.filter((r) => r[1] != null).map((r) => r[1] as number)
      const card: Card = { idx, label: p.label, unit: p.unit, group: p.g, rows, values, last: rows[rows.length - 1] }
      if (!map.has(p.g)) map.set(p.g, [])
      map.get(p.g)!.push(card)
    }
    return [...map.entries()]
  }, [meta.params, history, cutoff, paramIds])

  const total = groups.reduce((n, [, list]) => n + list.length, 0)

  if (total === 0) {
    return (
      <p className="rounded-lg border border-dashed p-4 text-sm text-muted-foreground">
        No hay mediciones de esta estación en el período elegido.
      </p>
    )
  }

  return (
    <div className="space-y-5">
      <p className="text-sm text-muted-foreground">
        {total} {total === 1 ? 'parámetro medido' : 'parámetros medidos'} en esta estación. Toca uno para ver su gráfico completo.
      </p>
      {groups.map(([group, list]) => (
        <section key={group} aria-label={group}>
          <h3 className="mb-2 text-xs font-semibold uppercase tracking-wide text-muted-foreground">{group}</h3>
          <ul className="space-y-2">
            {list.map((c) => {
              const hasNumbers = c.values.length > 0
              const avg = hasNumbers ? c.values.reduce((a, b) => a + b, 0) / c.values.length : null
              return (
                <li key={c.idx}>
                  <button
                    type="button"
                    onClick={() => onSelect(c.idx)}
                    className="group w-full rounded-lg border bg-card p-3 text-left transition-colors hover:border-ring hover:bg-accent/40 focus-visible:border-ring focus-visible:outline-none focus-visible:ring-3 focus-visible:ring-ring/30"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <p className="text-sm font-semibold leading-snug text-balance">{c.label}</p>
                        <p className="text-xs text-muted-foreground">
                          {formatInt(c.rows.length)} med. · {formatDay(Math.floor(c.rows[0][0]))} a {formatDay(Math.floor(c.last[0]))}
                        </p>
                      </div>
                      <ChevronRight className="mt-0.5 size-4 shrink-0 text-muted-foreground transition-transform group-hover:translate-x-0.5" aria-hidden />
                    </div>

                    <div className="mt-2 flex items-end gap-3">
                      <div className="shrink-0">
                        <p className="text-[11px] uppercase tracking-wide text-muted-foreground">Última</p>
                        <p className="text-lg font-semibold leading-tight">
                          {formatReading(c.last[1], c.last[2], c.last[3])}
                          {c.unit && <span className="ml-1 text-xs font-normal text-muted-foreground">{c.unit}</span>}
                        </p>
                      </div>
                      <div className="min-w-0 flex-1">
                        <Sparkline rows={c.rows} label={c.label} />
                      </div>
                    </div>

                    {hasNumbers && (
                      <dl className="mt-2 grid grid-cols-3 gap-2 border-t pt-2 text-xs">
                        <div>
                          <dt className="text-muted-foreground">Mínimo</dt>
                          <dd className="font-medium">{formatNumber(Math.min(...c.values))}</dd>
                        </div>
                        <div>
                          <dt className="text-muted-foreground">Promedio</dt>
                          <dd className="font-medium">{averageFmt.format(avg as number)}</dd>
                        </div>
                        <div>
                          <dt className="text-muted-foreground">Máximo</dt>
                          <dd className="font-medium">{formatNumber(Math.max(...c.values))}</dd>
                        </div>
                      </dl>
                    )}
                  </button>
                </li>
              )
            })}
          </ul>
        </section>
      ))}
    </div>
  )
}
