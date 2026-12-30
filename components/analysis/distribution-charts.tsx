'use client'

import { useMemo, useState } from 'react'
import { formatInt, formatPct, formatStat } from '@/lib/format'
import { useWidth } from './shared'

const M = { top: 10, right: 14, bottom: 26, left: 52 }

function ticks(lo: number, hi: number, n = 5) {
  return Array.from({ length: n }, (_, k) => lo + ((hi - lo) * k) / (n - 1))
}

/** Histograma de frecuencias (regla de Freedman-Diaconis acotada a 8-40 clases). */
export function Histogram({ values, unit, log = false, ariaLabel }: { values: number[]; unit: string; log?: boolean; ariaLabel: string }) {
  const [ref, width] = useWidth<HTMLDivElement>()
  const [hover, setHover] = useState<number | null>(null)
  const height = 240
  const bins = useMemo(() => {
    const xs = (log ? values.filter((v) => v > 0).map(Math.log10) : values).slice().sort((a, b) => a - b)
    if (!xs.length) return null
    const lo = xs[0]
    const hi = xs[xs.length - 1]
    if (lo === hi) return { lo: lo - 0.5, hi: hi + 0.5, counts: [xs.length], w: 1, n: xs.length }
    const q = (p: number) => {
      const h = (xs.length - 1) * p
      const f = Math.floor(h)
      return xs[f] + (xs[Math.min(f + 1, xs.length - 1)] - xs[f]) * (h - f)
    }
    const iqr = q(0.75) - q(0.25)
    const fd = iqr > 0 ? 2 * iqr * Math.cbrt(1 / xs.length) : (hi - lo) / 10
    const k = Math.min(40, Math.max(8, Math.ceil((hi - lo) / fd)))
    const w = (hi - lo) / k
    const counts = new Array(k).fill(0)
    for (const x of xs) counts[Math.min(k - 1, Math.floor((x - lo) / w))]++
    return { lo, hi, counts, w, n: xs.length }
  }, [values, log])

  if (!bins) return <p className="py-8 text-center text-xs text-muted-foreground">Sin valores representables.</p>
  const iw = Math.max(10, width - M.left - M.right)
  const ih = height - M.top - M.bottom
  const max = Math.max(...bins.counts)
  const bw = iw / bins.counts.length
  const lab = (x: number) => formatStat(log ? 10 ** x : x)
  return (
    <div ref={ref} className="relative w-full">
      {width > 0 && (
        <svg data-chart width={width} height={height} role="img" aria-label={ariaLabel} className="font-sans">
          {ticks(0, max, 4).map((t) => (
            <g key={t}>
              <line x1={M.left} x2={M.left + iw} y1={M.top + ih - (t / max) * ih} y2={M.top + ih - (t / max) * ih} stroke="var(--border)" />
              <text x={M.left - 6} y={M.top + ih - (t / max) * ih} dy="0.32em" textAnchor="end" fontSize={10} fill="var(--muted-foreground)">
                {formatInt(Math.round(t))}
              </text>
            </g>
          ))}
          {bins.counts.map((c, i) => (
            <rect
              key={i}
              x={M.left + i * bw + 0.5}
              width={Math.max(1, bw - 1)}
              y={M.top + ih - (c / max) * ih}
              height={(c / max) * ih}
              fill="var(--series-1)"
              opacity={hover === i ? 1 : 0.75}
              onPointerEnter={() => setHover(i)}
              onPointerLeave={() => setHover(null)}
            />
          ))}
          {ticks(bins.lo, bins.hi, 5).map((t) => (
            <text key={t} x={M.left + ((t - bins.lo) / (bins.hi - bins.lo)) * iw} y={height - 8} textAnchor="middle" fontSize={10} fill="var(--muted-foreground)">
              {lab(t)}
            </text>
          ))}
        </svg>
      )}
      {hover != null && (
        <div className="pointer-events-none absolute right-2 top-2 rounded-md border bg-popover px-2 py-1 text-xs shadow-sm">
          {lab(bins.lo + hover * bins.w)} – {lab(bins.lo + (hover + 1) * bins.w)} {unit}: <strong>{formatInt(bins.counts[hover])}</strong> (
          {formatPct((bins.counts[hover] / bins.n) * 100, 1)})
        </div>
      )}
    </div>
  )
}

/** Distribución acumulada empírica (ECDF) por grupo. */
export function Ecdf({
  groups,
  unit,
  log = false,
  ariaLabel,
}: {
  groups: { key: string; label: string; color: string; values: number[] }[]
  unit: string
  log?: boolean
  ariaLabel: string
}) {
  const [ref, width] = useWidth<HTMLDivElement>()
  const height = 260
  const prepared = useMemo(
    () => groups.map((g) => ({ ...g, xs: (log ? g.values.filter((v) => v > 0) : g.values).slice().sort((a, b) => a - b) })).filter((g) => g.xs.length),
    [groups, log],
  )
  if (!prepared.length) return <p className="py-8 text-center text-xs text-muted-foreground">Sin valores representables.</p>
  let lo = Infinity
  let hi = -Infinity
  for (const g of prepared) {
    lo = Math.min(lo, g.xs[0])
    hi = Math.max(hi, g.xs[g.xs.length - 1])
  }
  if (lo === hi) {
    lo -= 1
    hi += 1
  }
  const f = (v: number) => (log ? Math.log10(v) : v)
  const L = f(lo)
  const H = f(hi)
  const iw = Math.max(10, width - M.left - M.right)
  const ih = height - M.top - M.bottom
  const sx = (v: number) => M.left + ((f(v) - L) / (H - L)) * iw
  const sy = (p: number) => M.top + ih - p * ih
  return (
    <div ref={ref} className="w-full">
      {width > 0 && (
        <svg data-chart width={width} height={height} role="img" aria-label={ariaLabel} className="font-sans">
          {[0, 0.25, 0.5, 0.75, 1].map((p) => (
            <g key={p}>
              <line x1={M.left} x2={M.left + iw} y1={sy(p)} y2={sy(p)} stroke="var(--border)" />
              <text x={M.left - 6} y={sy(p)} dy="0.32em" textAnchor="end" fontSize={10} fill="var(--muted-foreground)">
                {formatPct(p * 100)}
              </text>
            </g>
          ))}
          {ticks(L, H, 5).map((t) => (
            <text key={t} x={M.left + ((t - L) / (H - L)) * iw} y={height - 8} textAnchor="middle" fontSize={10} fill="var(--muted-foreground)">
              {formatStat(log ? 10 ** t : t)}
            </text>
          ))}
          {prepared.map((g) => {
            const n = g.xs.length
            let d = `M${sx(g.xs[0]).toFixed(1)},${sy(0).toFixed(1)}`
            g.xs.forEach((x, i) => {
              d += `H${sx(x).toFixed(1)}V${sy((i + 1) / n).toFixed(1)}`
            })
            return (
              <path key={g.key} d={d} fill="none" stroke={g.color} strokeWidth={1.6}>
                <title>{`${g.label}: ${formatInt(n)} valores`}</title>
              </path>
            )
          })}
        </svg>
      )}
      <p className="text-xs text-muted-foreground">
        Eje vertical: proporción de mediciones menores o iguales al valor del eje horizontal ({unit}).
      </p>
    </div>
  )
}
