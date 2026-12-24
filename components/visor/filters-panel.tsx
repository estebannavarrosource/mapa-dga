'use client'

import { useMemo } from 'react'
import { ChevronDown, FilterX } from 'lucide-react'
import { DEFAULT_FILTERS, PERIODS, isFiltered } from '@/lib/data'
import { formatInt } from '@/lib/format'
import type { Filters, Meta, Period } from '@/lib/types'

type Props = {
  meta: Meta
  filters: Filters
  onChange: (f: Filters) => void
  shown: number
}

const selectClass =
  'h-10 w-full appearance-none rounded-lg border border-input bg-card pl-3 pr-9 text-sm text-foreground shadow-xs outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/30'

export function FiltersPanel({ meta, filters, onChange, shown }: Props) {
  const groups = useMemo(() => {
    const map = new Map<string, Meta['params']>()
    for (const p of meta.params) {
      if (p.q) continue
      if (!map.has(p.g)) map.set(p.g, [])
      map.get(p.g)!.push(p)
    }
    return [...map.entries()]
  }, [meta.params])

  const set = (patch: Partial<Filters>) => onChange({ ...filters, ...patch })

  return (
    <div className="space-y-4">
      <div>
        <p className="mb-1.5 text-xs font-semibold uppercase tracking-wide text-muted-foreground" id="period-label">
          Con mediciones recientes
        </p>
        <div role="group" aria-labelledby="period-label" className="grid grid-cols-4 gap-1 rounded-lg bg-muted p-1">
          {PERIODS.map((p) => (
            <button
              key={p.value}
              type="button"
              aria-pressed={filters.period === p.value}
              onClick={() => set({ period: p.value as Period })}
              className={`h-8 rounded-md text-xs font-medium transition-colors ${
                filters.period === p.value
                  ? 'bg-card text-primary shadow-sm ring-1 ring-border'
                  : 'text-muted-foreground hover:text-foreground'
              }`}
            >
              {p.label}
            </button>
          ))}
        </div>
        <p className="mt-1 text-xs text-muted-foreground">Solo estaciones con alguna medición dentro de este período.</p>
      </div>

      <div>
        <label htmlFor="origin" className="mb-1.5 block text-xs font-semibold uppercase tracking-wide text-muted-foreground">
          Quién monitorea
        </label>
        <div className="relative">
          <select
            id="origin"
            className={selectClass}
            value={filters.origin}
            onChange={(e) => set({ origin: e.target.value })}
          >
            <option value="all">Todos los organismos</option>
            {meta.origins.map((o) => (
              <option key={o.id} value={o.id}>
                {o.label} ({formatInt(o.n)})
              </option>
            ))}
          </select>
          <ChevronDown className="pointer-events-none absolute right-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden />
        </div>
      </div>

      <div>
        <label htmlFor="param" className="mb-1.5 block text-xs font-semibold uppercase tracking-wide text-muted-foreground">
          Qué se mide
        </label>
        <div className="relative">
          <select
            id="param"
            className={selectClass}
            value={filters.param ?? ''}
            onChange={(e) => set({ param: e.target.value === '' ? null : Number(e.target.value) })}
          >
            <option value="">Cualquier parámetro</option>
            {groups.map(([group, params]) => (
              <optgroup key={group} label={group}>
                {params.map((p) => (
                  <option key={p.i} value={p.i}>
                    {p.label}
                    {p.unit ? ` (${p.unit})` : ''} · {formatInt(p.s)} est.
                  </option>
                ))}
              </optgroup>
            ))}
          </select>
          <ChevronDown className="pointer-events-none absolute right-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden />
        </div>
      </div>

      <div className="flex items-center justify-between gap-2 border-t pt-3">
        <p className="text-sm text-muted-foreground" aria-live="polite">
          <span className="font-semibold text-foreground">{formatInt(shown)}</span> estaciones en el mapa
        </p>
        {isFiltered(filters) && (
          <button
            type="button"
            onClick={() => onChange(DEFAULT_FILTERS)}
            className="flex h-8 items-center gap-1.5 rounded-md px-2 text-sm font-medium text-primary hover:bg-accent"
          >
            <FilterX className="size-4" aria-hidden />
            Limpiar
          </button>
        )}
      </div>
    </div>
  )
}
