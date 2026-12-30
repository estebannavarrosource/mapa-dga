'use client'

import type { Describe } from '@/lib/stats/core'
import { formatInt, formatStat } from '@/lib/format'
import { useWidth } from './shared'

export type BoxItem = { key: string; label: string; color: string; d: Describe | null }

/**
 * Diagrama de caja horizontal. Caja = P25–P75, línea = mediana, bigotes =
 * valores extremos dentro de 1,5×IQR (Tukey) aproximados con min/max acotados.
 */
export function BoxPlot({ items, unit, log = false, ariaLabel }: { items: BoxItem[]; unit: string; log?: boolean; ariaLabel: string }) {
  const [ref, width] = useWidth<HTMLDivElement>()
  const rowH = 30
  const left = Math.min(200, Math.max(110, width * 0.3))
  const right = 16
  const top = 8
  const height = top + items.length * rowH + 26
  const valid = items.filter((i) => i.d && (!log || i.d.min > 0))
  let lo = Infinity
  let hi = -Infinity
  for (const i of valid) {
    lo = Math.min(lo, (i.d as Describe).min)
    hi = Math.max(hi, (i.d as Describe).max)
  }
  if (!Number.isFinite(lo)) {
    lo = 0
    hi = 1
  }
  if (lo === hi) {
    lo -= Math.abs(lo || 1) * 0.5
    hi += Math.abs(hi || 1) * 0.5
  }
  const iw = Math.max(10, width - left - right)
  const sx = log
    ? (v: number) => left + ((Math.log10(v) - Math.log10(lo)) / (Math.log10(hi) - Math.log10(lo) || 1)) * iw
    : (v: number) => left + ((v - lo) / (hi - lo)) * iw
  const ticks = log
    ? Array.from({ length: Math.ceil(Math.log10(hi)) - Math.floor(Math.log10(lo)) + 1 }, (_, k) => 10 ** (Math.floor(Math.log10(lo)) + k)).filter(
        (v) => v >= lo && v <= hi,
      )
    : Array.from({ length: 5 }, (_, k) => lo + ((hi - lo) * k) / 4)

  return (
    <div ref={ref} className="w-full">
      {width > 0 && (
        <svg width={width} height={height} role="img" aria-label={ariaLabel} className="font-sans">
          {ticks.map((t) => (
            <g key={t}>
              <line x1={sx(t)} x2={sx(t)} y1={top} y2={height - 22} stroke="var(--border)" />
              <text x={sx(t)} y={height - 8} textAnchor="middle" fontSize={10} fill="var(--muted-foreground)">
                {formatStat(t)}
              </text>
            </g>
          ))}
          {items.map((it, k) => {
            const y = top + k * rowH + rowH / 2
            const d = it.d
            const label = it.label.length > 30 ? `${it.label.slice(0, 29)}…` : it.label
            if (!d || (log && d.min <= 0)) {
              return (
                <g key={it.key}>
                  <text x={left - 8} y={y} dy="0.32em" textAnchor="end" fontSize={11} fill="var(--foreground)">
                    {label}
                  </text>
                  <text x={left + 4} y={y} dy="0.32em" fontSize={10} fill="var(--muted-foreground)">
                    {d ? 'No representable en escala logarítmica' : 'Sin mediciones cuantificadas'}
                  </text>
                </g>
              )
            }
            const wLo = Math.max(d.min, d.p25 - 1.5 * d.iqr)
            const wHi = Math.min(d.max, d.p75 + 1.5 * d.iqr)
            return (
              <g key={it.key}>
                <title>{`${it.label}: n=${formatInt(d.n)} · mín ${formatStat(d.min)} · P25 ${formatStat(d.p25)} · mediana ${formatStat(d.p50)} · P75 ${formatStat(d.p75)} · máx ${formatStat(d.max)} ${unit}`}</title>
                <text x={left - 8} y={y} dy="0.32em" textAnchor="end" fontSize={11} fill="var(--foreground)">
                  {label}
                </text>
                <line x1={sx(wLo)} x2={sx(wHi)} y1={y} y2={y} stroke="var(--muted-foreground)" />
                <line x1={sx(wLo)} x2={sx(wLo)} y1={y - 5} y2={y + 5} stroke="var(--muted-foreground)" />
                <line x1={sx(wHi)} x2={sx(wHi)} y1={y - 5} y2={y + 5} stroke="var(--muted-foreground)" />
                <rect
                  x={sx(d.p25)}
                  width={Math.max(1, sx(d.p75) - sx(d.p25))}
                  y={y - 9}
                  height={18}
                  fill={it.color}
                  fillOpacity={0.18}
                  stroke={it.color}
                />
                <line x1={sx(d.p50)} x2={sx(d.p50)} y1={y - 9} y2={y + 9} stroke={it.color} strokeWidth={2.2} />
                {d.min < wLo && <circle cx={sx(d.min)} cy={y} r={2.5} fill="none" stroke={it.color} />}
                {d.max > wHi && <circle cx={sx(d.max)} cy={y} r={2.5} fill="none" stroke={it.color} />}
              </g>
            )
          })}
        </svg>
      )}
      <p className="text-xs text-muted-foreground">
        Caja: percentiles 25 a 75 · línea interior: mediana · bigotes: hasta 1,5 × IQR · círculos: mínimo/máximo fuera de los bigotes. Unidad: {unit}.
      </p>
    </div>
  )
}
