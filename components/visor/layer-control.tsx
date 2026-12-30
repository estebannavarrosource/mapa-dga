'use client'

import { Layers } from 'lucide-react'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { Switch } from '@/components/ui/switch'
import type { BaseStyle, Overlays } from './map-view'

type Props = {
  base: BaseStyle
  onBase: (b: BaseStyle) => void
  overlays: Overlays
  onOverlays: (o: Overlays) => void
  basins: boolean
  onBasins: (on: boolean) => void
  canals: boolean
  onCanals: (on: boolean) => void
  canalsError?: boolean
}

const OVERLAY_ITEMS: { key: keyof Overlays; label: string; hint: string }[] = [
  { key: 'rivers', label: 'Ríos y quebradas', hint: 'Resalta los cursos de agua' },
  { key: 'boundaries', label: 'Límites administrativos', hint: 'Regiones, provincias y comunas' },
  { key: 'relief', label: 'Relieve', hint: 'Sombreado de cerros y cordillera' },
]

export function LayerControl({ base, onBase, overlays, onOverlays, basins, onBasins, canals, onCanals, canalsError }: Props) {
  return (
    <Popover>
      <PopoverTrigger
        aria-label="Capas y mapa base"
        className="flex h-10 items-center gap-2 rounded-lg bg-card px-3 text-sm font-medium text-foreground shadow-md ring-1 ring-border hover:bg-accent focus-visible:outline-2 focus-visible:outline-ring"
      >
        <Layers className="size-4" aria-hidden />
        Capas
      </PopoverTrigger>
      <PopoverContent align="start" className="w-72 gap-3">
        <fieldset className="space-y-2">
          <legend className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">Mapa base</legend>
          <div className="grid grid-cols-2 gap-2">
            {(
              [
                ['positron', 'Simple'],
                ['liberty', 'Detallado'],
              ] as const
            ).map(([v, label]) => (
              <button
                key={v}
                type="button"
                aria-pressed={base === v}
                onClick={() => onBase(v)}
                className={`rounded-md border px-3 py-2 text-sm font-medium ${
                  base === v ? 'border-primary bg-accent text-accent-foreground' : 'border-input hover:bg-muted'
                }`}
              >
                {label}
              </button>
            ))}
          </div>
        </fieldset>
        <fieldset className="space-y-2">
          <legend className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">Capas opcionales</legend>
          {OVERLAY_ITEMS.map((item) => (
            <label key={item.key} className="flex cursor-pointer items-center justify-between gap-3 rounded-md px-1 py-1.5">
              <span>
                <span className="block text-sm font-medium">{item.label}</span>
                <span className="block text-xs text-muted-foreground">{item.hint}</span>
              </span>
              <Switch
                checked={overlays[item.key]}
                onCheckedChange={(v) => onOverlays({ ...overlays, [item.key]: Boolean(v) })}
              />
            </label>
          ))}
        </fieldset>
        <fieldset className="space-y-2 border-t pt-3">
          <legend className="sr-only">Capas temáticas</legend>
          <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground" aria-hidden>
            Capas temáticas
          </p>
          <label className="flex cursor-pointer items-center justify-between gap-3 rounded-md px-1 py-1.5">
            <span>
              <span className="block text-sm font-medium">Cuencas (RM)</span>
              <span className="block text-xs text-muted-foreground">Cuencas, subcuencas y subsubcuencas de la Región Metropolitana</span>
            </span>
            <Switch checked={basins} onCheckedChange={(v) => onBasins(Boolean(v))} />
          </label>
          <label className="flex cursor-pointer items-center justify-between gap-3 rounded-md px-1 py-1.5">
            <span>
              <span className="block text-sm font-medium">Canales de riego (RM)</span>
              <span className="block text-xs text-muted-foreground">
                {canalsError ? 'No se pudo cargar la capa' : 'Red de canales DGA; los matrices en tono más oscuro'}
              </span>
            </span>
            <Switch checked={canals} onCheckedChange={(v) => onCanals(Boolean(v))} />
          </label>
        </fieldset>
      </PopoverContent>
    </Popover>
  )
}
