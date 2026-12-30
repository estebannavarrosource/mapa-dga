'use client'

import { useMemo, useState } from 'react'
import { CircleHelp, FlaskConical, Search, X } from 'lucide-react'
import { paramDisplay, principalParams } from '@/lib/analysis/params'
import { unitLabel } from '@/lib/analysis/scope'
import { normalize } from '@/lib/format'
import type { Meta } from '@/lib/types'
import { cn } from '@/lib/utils'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'

type Props = {
  meta: Meta
  value: number | null
  onChange: (p: number | null) => void
  /** parámetros con mediciones en el alcance actual; null = sin restricción */
  available: Set<number> | null
}

export function ParamPicker({ meta, value, onChange, available }: Props) {
  const [open, setOpen] = useState(false)
  const [all, setAll] = useState(false)
  const [query, setQuery] = useState('')

  const usable = useMemo(() => meta.params.filter((p) => !available || available.has(p.i)), [meta, available])
  const principal = useMemo(() => principalParams(usable), [usable])
  const q = normalize(query)
  const list = useMemo(() => {
    if (q) return usable.filter((p) => normalize(`${p.label} ${p.name}`).includes(q)).slice(0, 80)
    if (all) return [...usable].sort((a, b) => a.label.localeCompare(b.label, 'es')).slice(0, 400)
    return principal
  }, [q, all, usable, principal])

  const selected = value != null ? meta.params[value] : null
  const pick = (i: number) => {
    onChange(i)
    setOpen(false)
    setQuery('')
  }

  return (
    <div className="flex min-w-0 flex-col gap-1">
      <span className="text-xs font-medium text-muted-foreground">¿Qué quieres consultar?</span>
      <Popover open={open} onOpenChange={setOpen}>
        <div className="relative">
          <PopoverTrigger
            aria-label="Elegir parámetro"
            className="flex h-10 w-full items-center gap-2 rounded-md border border-input bg-card px-3 text-left text-sm hover:bg-accent focus-visible:outline-2 focus-visible:outline-ring"
          >
            <FlaskConical className="size-4 shrink-0 text-muted-foreground" aria-hidden />
            <span className={cn('min-w-0 flex-1 truncate', !selected && 'text-muted-foreground')}>
              {selected ? paramDisplay(selected).title : 'Todos los parámetros'}
            </span>
          </PopoverTrigger>
          {selected && (
            <button
              type="button"
              onClick={() => onChange(null)}
              aria-label="Quitar parámetro"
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
              placeholder="Buscar parámetro…"
              aria-label="Buscar parámetro"
              className="h-10 min-w-0 flex-1 bg-transparent text-sm outline-none placeholder:text-muted-foreground"
            />
          </div>
          <ul className="max-h-80 overflow-y-auto py-1">
            {!q && !all && <li className="px-3 pb-1 pt-2 text-xs font-semibold text-muted-foreground">Más consultados</li>}
            {list.length === 0 && <li className="px-3 py-4 text-sm text-muted-foreground">No hay parámetros con mediciones para esta combinación.</li>}
            {list.map((p) => {
              const d = paramDisplay(p)
              return (
                <li key={p.i} className="flex items-center">
                  <button
                    type="button"
                    onClick={() => pick(p.i)}
                    className={cn(
                      'flex min-w-0 flex-1 flex-col px-3 py-1.5 text-left text-sm hover:bg-accent focus-visible:bg-accent focus-visible:outline-none',
                      value === p.i && 'bg-secondary font-medium',
                    )}
                  >
                    <span className="truncate">{d.title}</span>
                    <span className="truncate text-xs text-muted-foreground">
                      {d.scientific ?? p.label} · {unitLabel(p.unit)}
                    </span>
                  </button>
                  {d.hint && (
                    <Tooltip>
                      <TooltipTrigger
                        aria-label={`Qué es ${d.title}`}
                        className="mr-2 flex size-7 shrink-0 items-center justify-center rounded text-muted-foreground hover:bg-muted"
                      >
                        <CircleHelp className="size-4" aria-hidden />
                      </TooltipTrigger>
                      <TooltipContent side="left" className="max-w-56">
                        {d.hint}
                      </TooltipContent>
                    </Tooltip>
                  )}
                </li>
              )
            })}
          </ul>
          {!q && (
            <button
              type="button"
              onClick={() => setAll((a) => !a)}
              className="border-t px-3 py-2 text-left text-sm font-medium text-primary hover:bg-accent focus-visible:outline-none"
            >
              {all ? 'Ver solo los más consultados' : `Ver todos los parámetros (${usable.length})`}
            </button>
          )}
        </PopoverContent>
      </Popover>
    </div>
  )
}
