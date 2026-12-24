'use client'

import { useId, useMemo, useRef, useState } from 'react'
import { MapPinOff, Search, X } from 'lucide-react'
import { normalize } from '@/lib/format'
import type { Meta, Station } from '@/lib/types'
import { BODY_COLORS } from '@/lib/data'

type Props = {
  meta: Meta
  onSelect: (id: string) => void
}

export function StationSearch({ meta, onSelect }: Props) {
  const [query, setQuery] = useState('')
  const [open, setOpen] = useState(false)
  const [active, setActive] = useState(0)
  const listId = useId()
  const inputRef = useRef<HTMLInputElement>(null)

  const index = useMemo(
    () => meta.stations.map((s) => ({ s, text: normalize(`${s.n} ${s.o} ${s.b}`) })),
    [meta.stations],
  )
  const originLabel = useMemo(() => Object.fromEntries(meta.origins.map((o) => [o.id, o.label])), [meta.origins])

  const results = useMemo<Station[]>(() => {
    const terms = normalize(query).split(/\s+/).filter(Boolean)
    if (!terms.length) return []
    return index
      .filter(({ text }) => terms.every((t) => text.includes(t)))
      .slice(0, 8)
      .map(({ s }) => s)
  }, [index, query])

  const choose = (s: Station) => {
    onSelect(s.id)
    setQuery('')
    setOpen(false)
    inputRef.current?.blur()
  }

  return (
    <div className="relative">
      <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden />
      <input
        ref={inputRef}
        type="search"
        role="combobox"
        aria-expanded={open && results.length > 0}
        aria-controls={listId}
        aria-autocomplete="list"
        aria-label="Buscar estación por nombre, organismo o tipo"
        placeholder="Buscar un río, pozo o estación…"
        value={query}
        onChange={(e) => {
          setQuery(e.target.value)
          setActive(0)
          setOpen(true)
        }}
        onFocus={() => setOpen(true)}
        onBlur={() => setTimeout(() => setOpen(false), 120)}
        onKeyDown={(e) => {
          if (e.nativeEvent.isComposing || e.keyCode === 229) return
          if (e.key === 'ArrowDown') {
            e.preventDefault()
            setActive((a) => Math.min(a + 1, results.length - 1))
          } else if (e.key === 'ArrowUp') {
            e.preventDefault()
            setActive((a) => Math.max(a - 1, 0))
          } else if (e.key === 'Enter' && results[active]) {
            e.preventDefault()
            choose(results[active])
          } else if (e.key === 'Escape') {
            setOpen(false)
          }
        }}
        className="h-11 w-full rounded-lg border border-input bg-card pl-9 pr-9 text-sm shadow-xs outline-none placeholder:text-muted-foreground focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/30 [&::-webkit-search-cancel-button]:hidden"
      />
      {query && (
        <button
          type="button"
          aria-label="Borrar búsqueda"
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => {
            setQuery('')
            inputRef.current?.focus()
          }}
          className="absolute right-2 top-1/2 flex size-7 -translate-y-1/2 items-center justify-center rounded-md text-muted-foreground hover:bg-muted"
        >
          <X className="size-4" aria-hidden />
        </button>
      )}
      {open && query.trim() && (
        <ul
          id={listId}
          role="listbox"
          className="absolute inset-x-0 top-full z-30 mt-1 max-h-80 overflow-y-auto rounded-lg border bg-popover p-1 shadow-lg"
        >
          {results.length === 0 && (
            <li className="px-3 py-3 text-sm text-muted-foreground">No hay estaciones que coincidan con “{query}”.</li>
          )}
          {results.map((s, i) => (
            <li key={s.id} role="option" aria-selected={i === active}>
              <button
                type="button"
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => choose(s)}
                onMouseEnter={() => setActive(i)}
                className={`flex w-full items-start gap-2.5 rounded-md px-2.5 py-2 text-left ${i === active ? 'bg-accent' : ''}`}
              >
                <span
                  className="mt-1.5 size-2.5 shrink-0 rounded-full"
                  style={{ background: BODY_COLORS[s.b] ?? '#94a3b8' }}
                  aria-hidden
                />
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-sm font-medium text-foreground">{s.n}</span>
                  <span className="block truncate text-xs text-muted-foreground">
                    {originLabel[s.o] ?? s.o} · {s.b}
                  </span>
                </span>
                {!s.loc && (
                  <span className="mt-0.5 flex shrink-0 items-center gap-1 text-[11px] text-muted-foreground" title="Sin ubicación en el mapa">
                    <MapPinOff className="size-3.5" aria-hidden />
                    <span className="sr-only">Sin ubicación en el mapa</span>
                  </span>
                )}
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}
