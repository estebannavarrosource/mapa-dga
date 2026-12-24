'use client'

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { formatDateTime, formatDay, formatNumber, formatReading } from '@/lib/format'
import type { Row } from '@/lib/types'

type Props = {
  rows: Row[]
  unit: string
  label: string
  height?: number
}

const M = { top: 12, right: 14, bottom: 26, left: 46 }

function niceTicks(min: number, max: number, count = 4) {
  if (min === max) return [min]
  const span = max - min
  const raw = span / count
  const pow = Math.pow(10, Math.floor(Math.log10(raw)))
  const f = raw / pow
  const step = (f < 1.5 ? 1 : f < 3 ? 2 : f < 7 ? 5 : 10) * pow
  const start = Math.ceil(min / step) * step
  const out: number[] = []
  for (let v = start; v <= max + step * 1e-9; v += step) out.push(Number(v.toPrecision(12)))
  return out
}

function timeTicks(minDay: number, maxDay: number, width: number) {
  const yearMs = 365.25
  const spanYears = (maxDay - minDay) / yearMs
  const maxTicks = Math.max(2, Math.floor(width / 70))
  const ticks: { d: number; label: string }[] = []
  if (spanYears > 1.5) {
    const startY = new Date(minDay * 86400000).getUTCFullYear()
    const endY = new Date(maxDay * 86400000).getUTCFullYear()
    const steps = [1, 2, 5, 10, 20]
    const step = steps.find((s) => (endY - startY) / s <= maxTicks) ?? 20
    for (let y = Math.ceil(startY / step) * step; y <= endY; y += step) {
      const d = Date.UTC(y, 0, 1) / 86400000
      if (d >= minDay && d <= maxDay) ticks.push({ d, label: String(y) })
    }
    if (ticks.length < 2) {
      ticks.length = 0
      for (let y = startY + 1; y <= endY; y++) ticks.push({ d: Date.UTC(y, 0, 1) / 86400000, label: String(y) })
    }
  } else {
    const start = new Date(minDay * 86400000)
    const monthStep = spanYears > 0.6 ? 2 : 1
    let y = start.getUTCFullYear()
    let m = start.getUTCMonth() + 1
    for (let i = 0; i < 40; i++) {
      const d = Date.UTC(y, m, 1) / 86400000
      if (d > maxDay) break
      if (d >= minDay) {
        const dt = new Date(d * 86400000)
        const label = new Intl.DateTimeFormat('es-CL', { month: 'short', timeZone: 'UTC' })
          .format(dt)
          .replace('.', '')
        ticks.push({ d, label: m % 12 === 0 || ticks.length === 0 ? `${label} ${dt.getUTCFullYear()}` : label })
      }
      m += monthStep
      y += Math.floor(m / 12)
      m = m % 12
    }
  }
  return ticks
}

export function TimeChart({ rows, unit, label, height = 220 }: Props) {
  const wrapRef = useRef<HTMLDivElement>(null)
  const [width, setWidth] = useState(320)
  const [hover, setHover] = useState<number | null>(null)

  useEffect(() => {
    const el = wrapRef.current
    if (!el) return
    const ro = new ResizeObserver(([e]) => setWidth(Math.max(240, Math.floor(e.contentRect.width))))
    ro.observe(el)
    return () => ro.disconnect()
  }, [])

  const points = useMemo(() => rows.filter((r) => r[1] != null), [rows])

  const geo = useMemo(() => {
    if (!points.length) return null
    const ts = points.map((p) => p[0])
    const vs = points.map((p) => p[1] as number)
    let minT = Math.min(...ts)
    let maxT = Math.max(...ts)
    if (minT === maxT) {
      minT -= 15
      maxT += 15
    }
    let minV = Math.min(...vs)
    let maxV = Math.max(...vs)
    const pad = (maxV - minV || Math.abs(maxV) || 1) * 0.1
    let lo = minV - pad
    const hi = maxV + pad
    if (minV >= 0 && lo < 0) lo = 0
    const yTicks = niceTicks(lo, hi)
    const yMin = Math.min(lo, yTicks[0] ?? lo)
    const yMax = Math.max(hi, yTicks[yTicks.length - 1] ?? hi)
    return { minT, maxT, yMin, yMax, yTicks, minV, maxV }
  }, [points])

  const innerW = width - M.left - M.right
  const innerH = height - M.top - M.bottom

  const x = useCallback(
    (t: number) => (geo ? M.left + ((t - geo.minT) / (geo.maxT - geo.minT)) * innerW : 0),
    [geo, innerW],
  )
  const y = useCallback(
    (v: number) => (geo ? M.top + (1 - (v - geo.yMin) / (geo.yMax - geo.yMin || 1)) * innerH : 0),
    [geo, innerH],
  )

  const path = useMemo(() => {
    if (!geo) return ''
    return points.map((p, i) => `${i ? 'L' : 'M'}${x(p[0]).toFixed(1)},${y(p[1] as number).toFixed(1)}`).join('')
  }, [points, geo, x, y])

  const xTicks = useMemo(() => (geo ? timeTicks(geo.minT, geo.maxT, innerW) : []), [geo, innerW])

  const onMove = (e: React.PointerEvent<SVGSVGElement>) => {
    if (!geo) return
    const rect = e.currentTarget.getBoundingClientRect()
    const t = geo.minT + ((e.clientX - rect.left - M.left) / innerW) * (geo.maxT - geo.minT)
    let lo = 0
    let hi = points.length - 1
    while (hi - lo > 1) {
      const mid = (lo + hi) >> 1
      if (points[mid][0] < t) lo = mid
      else hi = mid
    }
    const idx = Math.abs(points[lo][0] - t) <= Math.abs(points[hi][0] - t) ? lo : hi
    setHover(idx)
  }

  if (!geo) {
    return (
      <div className="flex h-40 items-center justify-center rounded-lg border border-dashed text-sm text-muted-foreground">
        No hay mediciones numéricas en este período.
      </div>
    )
  }

  const hp = hover != null ? points[hover] : null
  const showDots = points.length <= 300
  const tipLeft = hp ? Math.min(Math.max(x(hp[0]) - 70, 0), width - 150) : 0
  const summary = `Gráfico de ${label}: ${points.length} mediciones entre ${formatDay(Math.floor(geo.minT))} y ${formatDay(
    Math.floor(geo.maxT),
  )}. Mínimo ${formatNumber(geo.minV)} ${unit}, máximo ${formatNumber(geo.maxV)} ${unit}.`

  return (
    <div ref={wrapRef} className="relative w-full">
      <svg
        width={width}
        height={height}
        role="img"
        aria-label={summary}
        className="touch-pan-y select-none"
        onPointerMove={onMove}
        onPointerDown={onMove}
        onPointerLeave={() => setHover(null)}
      >
        {geo.yTicks.map((v) => (
          <g key={v}>
            <line x1={M.left} x2={width - M.right} y1={y(v)} y2={y(v)} className="stroke-border" strokeWidth={1} />
            <text x={M.left - 6} y={y(v) + 4} textAnchor="end" className="fill-muted-foreground text-[10px]">
              {formatNumber(v)}
            </text>
          </g>
        ))}
        {xTicks.map((t) => (
          <g key={t.d}>
            <line x1={x(t.d)} x2={x(t.d)} y1={M.top + innerH} y2={M.top + innerH + 4} className="stroke-border" />
            <text x={x(t.d)} y={height - 8} textAnchor="middle" className="fill-muted-foreground text-[10px]">
              {t.label}
            </text>
          </g>
        ))}
        <path d={path} fill="none" className="stroke-primary" strokeWidth={1.25} strokeLinejoin="round" opacity={points.length > 300 ? 0.75 : 1} />
        {showDots &&
          points.map((p, i) => (
            <circle
              key={i}
              cx={x(p[0])}
              cy={y(p[1] as number)}
              r={2.5}
              className={p[2] ? 'fill-card stroke-primary' : 'fill-primary'}
              strokeWidth={p[2] ? 1.5 : 0}
            />
          ))}
        {hp && (
          <g pointerEvents="none">
            <line x1={x(hp[0])} x2={x(hp[0])} y1={M.top} y2={M.top + innerH} className="stroke-muted-foreground" strokeDasharray="3 3" />
            <circle cx={x(hp[0])} cy={y(hp[1] as number)} r={5} className="fill-card stroke-primary" strokeWidth={2} />
          </g>
        )}
      </svg>
      {hp && (
        <div
          className="pointer-events-none absolute top-0 z-10 w-36 rounded-md border bg-popover px-2.5 py-1.5 text-xs shadow-md"
          style={{ left: tipLeft }}
        >
          <p className="font-semibold text-foreground">
            {formatReading(hp[1], hp[2])} <span className="font-normal text-muted-foreground">{unit}</span>
          </p>
          <p className="text-muted-foreground">{formatDateTime(hp[0])}</p>
        </div>
      )}
    </div>
  )
}
