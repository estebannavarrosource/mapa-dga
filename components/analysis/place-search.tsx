'use client'

import { useId, useMemo, useState } from 'react'
import { MapPin, Search, X } from 'lucide-react'
import { KIND_SINGULAR, PLACE_KINDS, isNonSpatialKind, placeKindOf, searchPlaces, type Place, type PlaceKind } from '@/lib/analysis/places'
import type { Meta } from '@/lib/types'
import { cn } from '@/lib/utils'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { usePlaceLabel, usePlaces } from './use-places'

type Props = {
  meta: Meta
  value: string | null
  onChange: (id: string | null) => void
  /** estaciones que miden el parámetro elegido; null = sin restricción */
  allowedStations: Set<string> | null
}

export function PlaceSearch({ meta, value, onChange, allowedStations }: Props) {
  const [open, setOpen] = useState(false)
  const [query, setQuery] = useState('')
  const [expanded, setExpanded] = useState<PlaceKind | null>(null)
  const listId = useId()
  const places = usePlaces(meta, open || (value != null && !isNonSpatialKind(placeKindOf(value))))
  const selected = usePlaceLabel(meta, value)

  const usable = useMemo(
    () => (allowedStations ? places.filter((p) => p.kind === 'cuenca' || p.kind === 'subcuenca' || p.kind === 'subsubcuenca' || p.kind === 'region' || p.stations.some((s) => allowedStations.has(s))) : places),
    [places, allowedStations],
  )
  const results = useMemo(() => searchPlaces(usable, query, Infinity), [usable, query])
  const grouped = useMemo(() => {
    const preview = query ? 6 : 3
    return PLACE_KINDS.map((k) => {
      const all = results.filter((r) => r.kind === k.kind)
      const items = expanded === k.kind ? all : all.slice(0, preview)
      return { ...k, items, total: all.length }
    }).filter((g) => g.total)
  }, [results, query, expanded])

  const handleOpenChange = (next: boolean) => {
    setOpen(next)
    setQuery('')
    setExpanded(null)
  }

  const pick = (p: Place) => {
    onChange(p.id)
    handleOpenChange(false)
  }

  return (
    <div className="flex min-w-0 flex-col gap-1">
      <span className="text-xs font-medium text-muted-foreground">¿Dónde?</span>
      <Popover open={open} onOpenChange={handleOpenChange}>
        <div className="relative">
          <PopoverTrigger
            aria-label="Buscar lugar"
            className="flex h-10 w-full items-center gap-2 rounded-md border border-input bg-card px-3 text-left text-sm hover:bg-accent focus-visible:outline-2 focus-visible:outline-ring"
          >
            <MapPin className="size-4 shrink-0 text-muted-foreground" aria-hidden />
            <span className={cn('min-w-0 flex-1 truncate', !selected && 'text-muted-foreground')}>
              {selected ? selected.label : 'Toda la información'}
            </span>
          </PopoverTrigger>
          {value && (
            <button
              type="button"
              onClick={() => onChange(null)}
              aria-label="Quitar lugar"
              className="absolute right-2 top-1/2 flex size-6 -translate-y-1/2 items-center justify-center rounded text-muted-foreground hover:bg-muted hover:text-foreground"
            >
              <X className="size-3.5" aria-hidden />
            </button>
          )}
        </div>
        <PopoverContent align="start" className="w-[min(92vw,420px)] gap-0 p-0">
          <div className="flex items-center gap-2 border-b px-3">
            <Search className="size-4 shrink-0 text-muted-foreground" aria-hidden />
            <input
              autoFocus
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Región, cuenca, río, estación o código…"
              aria-label="Buscar lugar"
              aria-controls={listId}
              className="h-10 min-w-0 flex-1 bg-transparent text-sm outline-none placeholder:text-muted-foreground"
            />
          </div>
          <div id={listId} className="max-h-80 overflow-y-auto py-1">
            {grouped.length === 0 && <p className="px-3 py-4 text-sm text-muted-foreground">No se encontraron lugares para &quot;{query}&quot;.</p>}
            {grouped.map((g) => (
              <div key={g.kind} role="group" aria-label={g.label}>
                <p className="px-3 pb-1 pt-2 text-xs font-semibold text-muted-foreground">{g.label}</p>
                <ul>
                  {g.items.map((p) => (
                    <li key={p.id}>
                      <button
                        type="button"
                        onClick={() => pick(p)}
                        className="flex w-full flex-col px-3 py-1.5 text-left text-sm hover:bg-accent focus-visible:bg-accent focus-visible:outline-none"
                      >
                        <span className="truncate">{p.label}</span>
                        {p.hint && (
                          <span className="truncate text-xs text-muted-foreground">
                            {KIND_SINGULAR[p.kind]} · {p.hint}
                          </span>
                        )}
                      </button>
                    </li>
                  ))}
                </ul>
                {g.total > g.items.length && (
                  <button
                    type="button"
                    onClick={() => setExpanded(g.kind)}
                    className="w-full px-3 py-1.5 text-left text-xs font-medium text-primary hover:bg-accent focus-visible:bg-accent focus-visible:outline-none"
                  >
                    Ver las {g.total} {g.label.toLowerCase()}
                  </button>
                )}
              </div>
            ))}
            <p className="border-t px-3 py-2 text-xs text-muted-foreground">
              Las comunas no están disponibles: la fuente no informa comuna por estación.
            </p>
          </div>
        </PopoverContent>
      </Popover>
    </div>
  )
}
