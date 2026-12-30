'use client'

import { useMemo, useState } from 'react'
import { Check, ChevronDown, Search } from 'lucide-react'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { normalize } from '@/lib/format'
import { cn } from '@/lib/utils'

export type Option = { value: string; label: string; hint?: string; disabled?: boolean }

const RENDER_LIMIT = 150

/** Selector con búsqueda/autocompletado. Múltiple o simple según `single`. */
export function MultiSelect({
  label,
  options,
  value,
  onChange,
  single,
  placeholder = 'Todos',
  className,
}: {
  label: string
  options: Option[]
  value: string[]
  onChange: (v: string[]) => void
  single?: boolean
  placeholder?: string
  className?: string
}) {
  const [open, setOpen] = useState(false)
  const [q, setQ] = useState('')
  const matches = useMemo(() => {
    const n = normalize(q.trim())
    return n ? options.filter((o) => normalize(`${o.label} ${o.hint ?? ''}`).includes(n)) : options
  }, [options, q])
  const selected = new Set(value)
  const labelOf = (v: string) => options.find((o) => o.value === v)?.label ?? v
  const summary = value.length === 0 ? placeholder : value.length === 1 ? labelOf(value[0]) : `${value.length} seleccionados`

  const toggle = (v: string) => {
    if (single) {
      onChange(selected.has(v) ? [] : [v])
      setOpen(false)
      setQ('')
      return
    }
    onChange(selected.has(v) ? value.filter((x) => x !== v) : [...value, v])
  }

  return (
    <div className={cn('flex min-w-0 flex-col gap-1', className)}>
      <span className="text-xs font-medium text-muted-foreground">{label}</span>
      <Popover
        open={open}
        onOpenChange={(o) => {
          setOpen(o)
          if (!o) setQ('')
        }}
      >
        <PopoverTrigger
          aria-label={`${label}: ${summary}`}
          className="flex h-9 w-full min-w-0 items-center justify-between gap-2 rounded-md border border-input bg-card px-2.5 text-left text-sm hover:bg-accent focus-visible:outline-2 focus-visible:outline-ring"
        >
          <span className={cn('truncate', value.length === 0 && 'text-muted-foreground')}>{summary}</span>
          <ChevronDown className="size-4 shrink-0 text-muted-foreground" aria-hidden />
        </PopoverTrigger>
        <PopoverContent align="start" className="w-[min(92vw,340px)] gap-2 p-2">
          <div className="relative">
            <Search className="pointer-events-none absolute left-2 top-1/2 size-3.5 -translate-y-1/2 text-muted-foreground" aria-hidden />
            <input
              autoFocus
              value={q}
              onChange={(e) => setQ(e.target.value)}
              placeholder="Buscar…"
              aria-label={`Buscar en ${label}`}
              className="h-8 w-full rounded-md border border-input bg-card pl-7 pr-2 text-sm focus-visible:outline-2 focus-visible:outline-ring"
            />
          </div>
          {!single && (
            <div className="flex items-center justify-between px-1 text-xs">
              <button
                type="button"
                className="font-medium text-primary hover:underline disabled:opacity-50"
                onClick={() => onChange([...new Set([...value, ...matches.filter((o) => !o.disabled).map((o) => o.value)])])}
                disabled={!matches.length}
              >
                Seleccionar {q ? 'coincidencias' : 'todos'} ({matches.length})
              </button>
              <button type="button" className="text-muted-foreground hover:underline disabled:opacity-50" onClick={() => onChange([])} disabled={!value.length}>
                Limpiar
              </button>
            </div>
          )}
          <ul role="listbox" aria-multiselectable={!single} aria-label={label} className="max-h-72 overflow-y-auto">
            {matches.slice(0, RENDER_LIMIT).map((o) => {
              const on = selected.has(o.value)
              return (
                <li key={o.value} role="option" aria-selected={on}>
                  <button
                    type="button"
                    disabled={o.disabled}
                    onClick={() => toggle(o.value)}
                    className="flex w-full items-start gap-2 rounded px-1.5 py-1.5 text-left text-sm hover:bg-accent focus-visible:bg-accent focus-visible:outline-none disabled:opacity-40"
                  >
                    <span
                      className={cn(
                        'mt-0.5 flex size-4 shrink-0 items-center justify-center rounded border',
                        on ? 'border-primary bg-primary text-primary-foreground' : 'border-input',
                        single && 'rounded-full',
                      )}
                      aria-hidden
                    >
                      {on && <Check className="size-3" />}
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="block leading-snug">{o.label}</span>
                      {o.hint && <span className="block text-xs text-muted-foreground">{o.hint}</span>}
                    </span>
                  </button>
                </li>
              )
            })}
            {matches.length > RENDER_LIMIT && (
              <li className="px-1.5 py-1 text-xs text-muted-foreground">
                {matches.length - RENDER_LIMIT} resultados más: escribe para acotar la búsqueda.
              </li>
            )}
            {!matches.length && <li className="px-1.5 py-2 text-xs text-muted-foreground">Sin coincidencias.</li>}
          </ul>
        </PopoverContent>
      </Popover>
    </div>
  )
}
