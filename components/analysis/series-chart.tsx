'use client'

import { useMemo, useRef, useState, type PointerEvent } from 'react'
import type { ContextEvent } from '@/lib/analysis/events'
import { formatReading, formatShortDay, formatStat } from '@/lib/format'
import { CMP_EQUAL, type Obs } from '@/lib/stats/series'
import { SERIES_SHAPES, useWidth } from './shared'

export type ChartSeries = {
  key: string
  label: string
  color: string
  shape?: (typeof SERIES_SHAPES)[number]
  obs: readonly Obs[]
  hidden?: boolean
}

export type Bands = { p5: number; p25: number; p50: number; p75: number; p95: number } | null

type Props = {
  series: ChartSeries[]
  unit: string
  height?: number
  /** dominio temporal visible [desde, hasta] en días */
  domain: [number, number]
  onZoom?: (d: [number, number]) => void
  bands?: Bands
  showIqr?: boolean
  showP90?: boolean
  showMedian?: boolean
  events?: ContextEvent[]
  highlightLatest?: boolean
  connect?: boolean
  log?: boolean
  /** dominio Y común (para gráficos sincronizados) */
  yDomain?: [number, number] | null
  compact?: boolean
  ariaLabel: string
}

const M = { top: 12, right: 14, bottom: 26, left: 56 }

function niceTicks(min: number, max: number, count = 5) {
  if (!(max > min)) return [min]
  const step0 = (max - min) / count
  const mag = 10 ** Math.floor(Math.log10(step0))
  const err = step0 / mag
  const step = (err >= 7.5 ? 10 : err >= 3.5 ? 5 : err >= 1.5 ? 2 : 1) * mag
  const out: number[] = []
  for (let v = Math.ceil(min / step) * step; v <= max + step * 1e-9; v += step) out.push(Math.abs(v) < step * 1e-9 ? 0 : v)
  return out
}

function timeTicks(from: number, to: number, width: number) {
  const span = to - from
  const maxTicks = Math.max(2, Math.floor(width / 90))
  const yearSpan = span / 365.25
  const out: { t: number; label: string }[] = []
  if (yearSpan > 2) {
    const step = Math.max(1, Math.ceil(yearSpan / maxTicks))
    const y0 = new Date(from * 864e5).getUTCFullYear()
    const y1 = new Date(to * 864e5).getUTCFullYear()
    for (let y = Math.ceil(y0 / step) * step; y <= y1; y += step) {
      const t = Date.UTC(y, 0, 1) / 864e5
      if (t >= from && t <= to) out.push({ t, label: String(y) })
    }
  } else {
    const months = Math.max(1, Math.ceil(span / 30.4 / maxTicks))
    const d0 = new Date(from * 864e5)
    let y = d0.getUTCFullYear()
    let m = d0.getUTCMonth() + 1
    const fmt = new Intl.DateTimeFormat('es-CL', { month: 'short', year: '2-digit', timeZone: 'UTC' })
    for (let i = 0; i < 60; i++) {
      if (m > 11) {
        y += Math.floor(m / 12)
        m %= 12
      }
      const t = Date.UTC(y, m, 1) / 864e5
      if (t > to) break
      if (t >= from && m % months === 0) out.push({ t, label: fmt.format(new Date(t * 864e5)) })
      m++
    }
    if (!out.length) out.push({ t: from, label: formatShortDay(from) })
  }
  return out
}

function Marker({ shape, x, y, r, color, open }: { shape: string; x: number; y: number; r: number; color: string; open?: boolean }) {
  const fill = open || shape === 'circle-open' ? 'var(--card)' : color
  const common = { fill, stroke: color, strokeWidth: 1.3 }
  switch (shape) {
    case 'square':
      return <rect x={x - r} y={y - r} width={r * 2} height={r * 2} {...common} />
    case 'triangle':
      return <path d={`M${x},${y - r * 1.2}L${x + r * 1.1},${y + r * 0.8}L${x - r * 1.1},${y + r * 0.8}Z`} {...common} />
    case 'diamond':
      return <path d={`M${x},${y - r * 1.3}L${x + r * 1.1},${y}L${x},${y + r * 1.3}L${x - r * 1.1},${y}Z`} {...common} />
    case 'cross':
      return <path d={`M${x - r},${y - r}L${x + r},${y + r}M${x + r},${y - r}L${x - r},${y + r}`} stroke={color} strokeWidth={1.6} fill="none" />
    default:
      return <circle cx={x} cy={y} r={r} {...common} />
  }
}

export function SeriesChart({
  series,
  unit,
  height = 300,
  domain,
  onZoom,
  bands,
  showIqr = true,
  showP90 = false,
  showMedian = true,
  events = [],
  highlightLatest = true,
  connect = true,
  log = false,
  yDomain,
  compact,
  ariaLabel,
}: Props) {
  const [wrapRef, width] = useWidth<HTMLDivElement>()
  const [hover, setHover] = useState<{ si: number; i: number } | null>(null)
  const [drag, setDrag] = useState<{ a: number; b: number } | null>(null)
  const svgRef = useRef<SVGSVGElement>(null)
  const margin = compact ? { ...M, left: 48, bottom: 22 } : M
  const iw = Math.max(10, width - margin.left - margin.right)
  const ih = Math.max(10, height - margin.top - margin.bottom)
  const [x0, x1] = domain[1] > domain[0] ? domain : [domain[0] - 1, domain[0] + 1]

  const visible = useMemo(
    () =>
      series.map((s) => {
        if (s.hidden) return [] as Obs[]
        return s.obs.filter((o) => o.v != null && Number.isFinite(o.v) && o.t >= x0 && o.t <= x1 && (!log || (o.v as number) > 0))
      }),
    [series, x0, x1, log],
  )

  const [y0, y1] = useMemo(() => {
    if (yDomain) return yDomain
    let lo = Infinity
    let hi = -Infinity
    for (const arr of visible)
      for (const o of arr) {
        lo = Math.min(lo, o.v as number)
        hi = Math.max(hi, o.v as number)
      }
    if (bands) {
      const extra = showP90 ? [bands.p5, bands.p95] : showIqr ? [bands.p25, bands.p75] : [bands.p50]
      for (const v of extra) if (!log || v > 0) {
        lo = Math.min(lo, v)
        hi = Math.max(hi, v)
      }
    }
    if (!Number.isFinite(lo)) return [0, 1]
    if (log) return [lo / 1.3, hi * 1.3]
    if (lo === hi) return [lo - Math.abs(lo || 1) * 0.5, hi + Math.abs(hi || 1) * 0.5]
    const pad = (hi - lo) * 0.08
    return [lo - pad, hi + pad]
  }, [visible, bands, showIqr, showP90, log, yDomain])

  const sx = (t: number) => margin.left + ((t - x0) / (x1 - x0)) * iw
  const sy = log
    ? (v: number) => margin.top + ih - ((Math.log10(v) - Math.log10(y0)) / (Math.log10(y1) - Math.log10(y0))) * ih
    : (v: number) => margin.top + ih - ((v - y0) / (y1 - y0)) * ih
  const inv = (px: number) => x0 + ((px - margin.left) / iw) * (x1 - x0)

  const yTicks = log
    ? (() => {
        const out: number[] = []
        for (let e = Math.floor(Math.log10(y0)); e <= Math.ceil(Math.log10(y1)); e++) {
          const v = 10 ** e
          if (v >= y0 && v <= y1) out.push(v)
        }
        return out.length ? out : [y0, y1]
      })()
    : niceTicks(y0, y1, compact ? 3 : 5)
  const xTicks = width ? timeTicks(x0, x1, iw) : []
  const totalPts = visible.reduce((a, v) => a + v.length, 0)
  const r = totalPts > 1500 ? 1.8 : totalPts > 400 ? 2.4 : 3.2

  const latest = useMemo(() => {
    if (!highlightLatest) return null
    const s = series.findIndex((x) => !x.hidden)
    if (s < 0) return null
    const all = series[s].obs
    for (let i = all.length - 1; i >= 0; i--) if (all[i].v != null) return { s, o: all[i] }
    return null
  }, [series, highlightLatest])

  const pointer = (e: PointerEvent<SVGSVGElement>) => {
    const rect = e.currentTarget.getBoundingClientRect()
    return { x: e.clientX - rect.left, y: e.clientY - rect.top }
  }

  const onMove = (e: PointerEvent<SVGSVGElement>) => {
    const p = pointer(e)
    if (drag) {
      setDrag({ ...drag, b: p.x })
      return
    }
    let best: { si: number; i: number; d: number } | null = null
    visible.forEach((arr, si) => {
      for (let i = 0; i < arr.length; i++) {
        const dx = sx(arr[i].t) - p.x
        if (Math.abs(dx) > 30) continue
        const dy = sy(arr[i].v as number) - p.y
        const d = dx * dx + dy * dy * 0.25
        if (!best || d < best.d) best = { si, i, d }
      }
    })
    setHover(best ? { si: (best as { si: number }).si, i: (best as { i: number }).i } : null)
  }

  const onUp = () => {
    if (drag && onZoom && Math.abs(drag.b - drag.a) > 8) {
      const a = inv(Math.min(drag.a, drag.b))
      const b = inv(Math.max(drag.a, drag.b))
      onZoom([Math.max(x0, a), Math.min(x1, b)])
    }
    setDrag(null)
  }

  const hov = hover ? visible[hover.si]?.[hover.i] : null
  const hovSeries = hover ? series[hover.si] : null
  const yFmt = (v: number) => formatStat(v)

  return (
    <div ref={wrapRef} className="relative w-full select-none" style={{ height }}>
      {width > 0 && (
        <svg
          ref={svgRef}
          data-chart
          width={width}
          height={height}
          role="img"
          aria-label={ariaLabel}
          className="touch-pan-y font-sans"
          onPointerMove={onMove}
          onPointerLeave={() => {
            setHover(null)
            setDrag(null)
          }}
          onPointerDown={(e) => {
            if (!onZoom || e.pointerType === 'touch') return
            const p = pointer(e)
            setDrag({ a: p.x, b: p.x })
          }}
          onPointerUp={onUp}
        >
          <defs>
            <clipPath id={`clip-${ariaLabel.length}-${height}`}>
              <rect x={margin.left} y={margin.top} width={iw} height={ih} />
            </clipPath>
          </defs>
          {yTicks.map((v) => (
            <g key={v}>
              <line x1={margin.left} x2={margin.left + iw} y1={sy(v)} y2={sy(v)} stroke="var(--border)" />
              <text x={margin.left - 6} y={sy(v)} dy="0.32em" textAnchor="end" fontSize={10} fill="var(--muted-foreground)">
                {yFmt(v)}
              </text>
            </g>
          ))}
          {xTicks.map((t) => (
            <text key={t.t} x={sx(t.t)} y={height - 6} textAnchor="middle" fontSize={10} fill="var(--muted-foreground)">
              {t.label}
            </text>
          ))}
          {!compact && (
            <text x={10} y={margin.top + ih / 2} transform={`rotate(-90 10 ${margin.top + ih / 2})`} textAnchor="middle" fontSize={10} fill="var(--muted-foreground)">
              {unit}
            </text>
          )}

          <g clipPath={`url(#clip-${ariaLabel.length}-${height})`}>
            {bands && showP90 && (!log || bands.p5 > 0) && (
              <rect x={margin.left} width={iw} y={sy(bands.p95)} height={Math.max(0, sy(bands.p5) - sy(bands.p95))} fill="var(--series-1)" opacity={0.07} />
            )}
            {bands && showIqr && (!log || bands.p25 > 0) && (
              <rect x={margin.left} width={iw} y={sy(bands.p75)} height={Math.max(0, sy(bands.p25) - sy(bands.p75))} fill="var(--series-1)" opacity={0.14} />
            )}
            {bands && showMedian && (!log || bands.p50 > 0) && (
              <line x1={margin.left} x2={margin.left + iw} y1={sy(bands.p50)} y2={sy(bands.p50)} stroke="var(--series-1)" strokeWidth={1.4} strokeDasharray="6 4" />
            )}

            {events.map((ev) => {
              const end = ev.end ?? ev.start
              if (end < x0 || ev.start > x1) return null
              return ev.end != null ? (
                <rect key={ev.id} x={sx(ev.start)} width={Math.max(2, sx(end + 1) - sx(ev.start))} y={margin.top} height={ih} fill="var(--muted-foreground)" opacity={0.12}>
                  <title>{`${ev.name}: ${formatShortDay(ev.start)} a ${formatShortDay(end)}`}</title>
                </rect>
              ) : (
                <g key={ev.id}>
                  <line x1={sx(ev.start)} x2={sx(ev.start)} y1={margin.top} y2={margin.top + ih} stroke="var(--foreground)" strokeWidth={1.2} strokeDasharray="2 3" />
                  <title>{`${ev.name}: ${formatShortDay(ev.start)}`}</title>
                </g>
              )
            })}

            {visible.map((arr, si) => {
              const s = series[si]
              if (!arr.length) return null
              const line =
                connect && arr.length > 1
                  ? arr.map((o, i) => `${i ? 'L' : 'M'}${sx(o.t).toFixed(1)},${sy(o.v as number).toFixed(1)}`).join('')
                  : null
              return (
                <g key={s.key}>
                  {line && <path d={line} fill="none" stroke={s.color} strokeWidth={1} opacity={0.45} />}
                  {arr.map((o, i) => (
                    <Marker key={i} shape={s.shape ?? 'circle'} x={sx(o.t)} y={sy(o.v as number)} r={r} color={s.color} open={o.c !== CMP_EQUAL} />
                  ))}
                </g>
              )
            })}

            {latest && latest.o.t >= x0 && latest.o.t <= x1 && (!log || (latest.o.v as number) > 0) && (
              <g>
                <circle cx={sx(latest.o.t)} cy={sy(latest.o.v as number)} r={r + 4} fill="none" stroke="var(--foreground)" strokeWidth={1.6} />
                {!compact && (
                  <text x={sx(latest.o.t) - 8} y={sy(latest.o.v as number) - 10} textAnchor="end" fontSize={10} fontWeight={600} fill="var(--foreground)">
                    Última
                  </text>
                )}
              </g>
            )}
          </g>

          {drag && (
            <rect x={Math.min(drag.a, drag.b)} width={Math.abs(drag.b - drag.a)} y={margin.top} height={ih} fill="var(--primary)" opacity={0.12} />
          )}
          {hov && (
            <circle cx={sx(hov.t)} cy={sy(hov.v as number)} r={r + 2.5} fill="none" stroke={hovSeries?.color} strokeWidth={2} />
          )}
        </svg>
      )}
      {hov && hovSeries && (
        <div
          className="pointer-events-none absolute z-10 w-max max-w-[240px] rounded-md border bg-popover px-2.5 py-1.5 text-xs shadow-sm"
          style={{
            left: Math.min(Math.max(0, sx(hov.t) + 10), Math.max(0, width - 200)),
            top: Math.max(0, sy(hov.v as number) - 56),
          }}
        >
          {series.length > 1 && <p className="truncate font-medium">{hovSeries.label}</p>}
          <p className="font-semibold tabular-nums">
            {formatReading(hov.v, hov.c, hov.text)} {unit}
          </p>
          <p className="text-muted-foreground">{formatShortDay(hov.t)}</p>
          {hov.c !== CMP_EQUAL && <p className="text-muted-foreground">{hov.c === 1 ? 'Bajo límite analítico' : 'Sobre límite analítico'}</p>}
        </div>
      )}
      {width > 0 && totalPts === 0 && (
        <p className="absolute inset-0 flex items-center justify-center text-xs text-muted-foreground">Sin mediciones numéricas en el intervalo visible.</p>
      )}
    </div>
  )
}

export function ChartLegend({
  bands,
  showIqr,
  showP90,
  showMedian,
  events,
  hasCensored,
}: {
  bands: boolean
  showIqr: boolean
  showP90: boolean
  showMedian: boolean
  events: boolean
  hasCensored: boolean
}) {
  return (
    <ul className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted-foreground">
      <li className="flex items-center gap-1.5">
        <span className="size-2.5 rounded-full bg-[var(--series-1)]" aria-hidden />
        Medición
      </li>
      {hasCensored && (
        <li className="flex items-center gap-1.5">
          <span className="size-2.5 rounded-full border-[1.5px] border-[var(--series-1)] bg-card" aria-hidden />
          Bajo/sobre límite analítico (valor informado)
        </li>
      )}
      <li className="flex items-center gap-1.5">
        <span className="size-3 rounded-full border-[1.5px] border-foreground" aria-hidden />
        Última medición
      </li>
      {bands && showMedian && (
        <li className="flex items-center gap-1.5">
          <span className="w-4 border-t-[1.5px] border-dashed border-[var(--series-1)]" aria-hidden />
          Mediana histórica
        </li>
      )}
      {bands && showIqr && (
        <li className="flex items-center gap-1.5">
          <span className="h-2.5 w-4 bg-[var(--series-1)]/20" aria-hidden />
          Zona central (P25–P75)
        </li>
      )}
      {bands && showP90 && (
        <li className="flex items-center gap-1.5">
          <span className="h-2.5 w-4 bg-[var(--series-1)]/10" aria-hidden />
          Rango habitual (P5–P95)
        </li>
      )}
      {events && (
        <li className="flex items-center gap-1.5">
          <span className="h-3 border-l-[1.5px] border-dotted border-foreground" aria-hidden />
          Evento de contexto
        </li>
      )}
    </ul>
  )
}
