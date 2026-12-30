'use client'

import { useMemo, useState } from 'react'
import { AlertTriangle, ChevronDown, Maximize2, RotateCcw, Search, Undo2, X } from 'lucide-react'
import { Switch } from '@/components/ui/switch'
import { Skeleton } from '@/components/ui/skeleton'
import {
  BASIN_ATTRIBUTION,
  BASIN_LEVELS,
  countByUnit,
  matchesCode,
  searchUnits,
  visibleUnits,
  type BasinFeature,
  type BasinMatch,
  type BasinState,
  type CatalogEntry,
} from '@/lib/basins'
import { formatInt } from '@/lib/format'
import type { Meta } from '@/lib/types'

type Props = {
  meta: Meta
  state: BasinState
  onChange: (s: BasinState) => void
  catalog: CatalogEntry[] | undefined
  units: BasinFeature[] | undefined
  loading: boolean
  error: boolean
  onRetry: () => void
  matches: Map<string, BasinMatch>
  onSelectStation: (id: string) => void
  onFitUnit: (code: string) => void
  onFitRegion: () => void
}

const selectClass =
  'h-10 w-full appearance-none rounded-lg border border-input bg-card pl-3 pr-9 text-sm text-foreground shadow-xs outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/30 disabled:opacity-60'

const km2 = (v: number) => `${v.toLocaleString('es-CL', { maximumFractionDigits: 2 })} km²`

export function BasinsPanel(p: Props) {
  const { state, onChange } = p
  const [query, setQuery] = useState('')
  const levelInfo = BASIN_LEVELS.find((l) => l.value === state.level)!

  const shownUnits = useMemo(
    () => searchUnits(visibleUnits(p.units ?? [], state), query).sort((a, b) => a.properties.codigo_bna.localeCompare(b.properties.codigo_bna)),
    [p.units, state, query],
  )
  const counts = useMemo(() => countByUnit(p.matches), [p.matches])
  const selected = p.units?.find((f) => f.properties.codigo_bna === state.selected) ?? null

  const cuencaOptions = (p.catalog ?? []).filter((c) => c.nivel === 'cuenca' && (state.includeBorder || c.rm_bna))
  const subOptions = (p.catalog ?? []).filter(
    (c) => c.nivel === 'subcuenca' && (state.includeBorder || c.rm_bna) && (!state.cuenca || c.cod_cuenca === state.cuenca),
  )

  const set = (patch: Partial<BasinState>) => onChange({ ...state, ...patch })
  const hasFilters = Boolean(state.cuenca || state.subcuenca || state.selected || query)
  const clear = () => {
    setQuery('')
    set({ cuenca: null, subcuenca: null, selected: null })
  }

  const stationsInSelected = useMemo(() => {
    if (!state.selected) return []
    return p.meta.stations
      .filter((s) => matchesCode(p.matches.get(s.id), state.selected!))
      .map((s) => ({ s, border: p.matches.get(s.id)?.status === 'limite' }))
      .sort((a, b) => a.s.n.localeCompare(b.s.n, 'es'))
  }, [p.meta, p.matches, state.selected])

  return (
    <section aria-labelledby="basins-title" className="space-y-4 rounded-lg border bg-card p-3.5">
      <div className="flex items-start justify-between gap-2">
        <div>
          <h2 id="basins-title" className="text-sm font-semibold">
            Unidades hidrográficas
          </h2>
          <p className="text-xs leading-relaxed text-muted-foreground">Región Metropolitana · {BASIN_ATTRIBUTION}</p>
        </div>
        <button
          type="button"
          onClick={() => set({ active: false, cuenca: null, subcuenca: null, selected: null })}
          className="flex size-8 shrink-0 items-center justify-center rounded-md text-muted-foreground hover:bg-muted focus-visible:outline-2 focus-visible:outline-ring"
          aria-label="Ocultar capa de unidades hidrográficas"
        >
          <X className="size-4" aria-hidden />
        </button>
      </div>

      <div role="group" aria-label="Nivel" className="grid grid-cols-3 gap-1 rounded-lg bg-muted p-1">
        {BASIN_LEVELS.map((l) => (
          <button
            key={l.value}
            type="button"
            aria-pressed={state.level === l.value}
            onClick={() => set({ level: l.value, selected: null, subcuenca: l.value === 'subsubcuenca' ? state.subcuenca : null })}
            className={`h-8 rounded-md text-xs font-medium focus-visible:outline-2 focus-visible:outline-ring ${
              state.level === l.value ? 'bg-card text-primary shadow-xs' : 'text-muted-foreground hover:text-foreground'
            }`}
          >
            {l.plural}
          </button>
        ))}
      </div>

      <label className="flex cursor-pointer items-center justify-between gap-3">
        <span>
          <span className="block text-sm font-medium">Incluir cruces adicionales del borde</span>
          <span className="block text-xs text-muted-foreground">Unidades no adscritas a la RM por la DGA que la intersectan</span>
        </span>
        <Switch
          checked={state.includeBorder}
          onCheckedChange={(v) => {
            const on = Boolean(v)
            const keep = (code: string | null, lvl: 'cuenca' | 'subcuenca') =>
              on || !code || p.catalog?.some((c) => c.nivel === lvl && c.codigo_bna === code && c.rm_bna) ? code : null
            set({
              includeBorder: on,
              cuenca: keep(state.cuenca, 'cuenca'),
              subcuenca: keep(state.subcuenca, 'subcuenca'),
              selected: on || !selected || selected.properties.rm_bna ? state.selected : null,
            })
          }}
        />
      </label>

      {state.level !== 'cuenca' && (
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-1">
          <div>
            <label htmlFor="basin-cuenca" className="mb-1 block text-xs font-semibold uppercase tracking-wide text-muted-foreground">
              Cuenca
            </label>
            <div className="relative">
              <select
                id="basin-cuenca"
                className={selectClass}
                value={state.cuenca ?? ''}
                disabled={!p.catalog}
                onChange={(e) => set({ cuenca: e.target.value || null, subcuenca: null, selected: null })}
              >
                <option value="">Todas las cuencas</option>
                {cuencaOptions.map((c) => (
                  <option key={c.codigo_bna} value={c.codigo_bna}>
                    {c.codigo_bna} · {c.nombre}
                  </option>
                ))}
              </select>
              <ChevronDown className="pointer-events-none absolute right-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden />
            </div>
          </div>
          {state.level === 'subsubcuenca' && (
            <div>
              <label htmlFor="basin-sub" className="mb-1 block text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                Subcuenca
              </label>
              <div className="relative">
                <select
                  id="basin-sub"
                  className={selectClass}
                  value={state.subcuenca ?? ''}
                  disabled={!p.catalog}
                  onChange={(e) => set({ subcuenca: e.target.value || null, selected: null })}
                >
                  <option value="">Todas las subcuencas</option>
                  {subOptions.map((c) => (
                    <option key={c.codigo_bna} value={c.codigo_bna}>
                      {c.codigo_bna} · {c.nombre}
                    </option>
                  ))}
                </select>
                <ChevronDown className="pointer-events-none absolute right-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden />
              </div>
            </div>
          )}
        </div>
      )}

      {p.error ? (
        <div role="alert" className="flex items-center justify-between gap-3 rounded-md border border-destructive/40 bg-destructive/5 p-3 text-sm">
          <span>No se pudo cargar la capa de {levelInfo.plural.toLowerCase()}.</span>
          <button type="button" onClick={p.onRetry} className="flex shrink-0 items-center gap-1.5 font-medium text-primary hover:underline">
            <RotateCcw className="size-3.5" aria-hidden />
            Reintentar
          </button>
        </div>
      ) : p.loading ? (
        <div className="space-y-2" role="status" aria-label={`Cargando ${levelInfo.plural.toLowerCase()}`}>
          <Skeleton className="h-9 w-full" />
          <Skeleton className="h-24 w-full" />
        </div>
      ) : selected ? (
        <UnitCard
          unit={selected}
          stations={stationsInSelected}
          onFitUnit={() => p.onFitUnit(selected.properties.codigo_bna)}
          onFitRegion={() => {
            set({ selected: null })
            p.onFitRegion()
          }}
          onSelectStation={p.onSelectStation}
        />
      ) : (
        <div className="space-y-2">
          <div className="relative">
            <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden />
            <input
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Buscar por nombre o código BNA"
              aria-label={`Buscar ${levelInfo.plural.toLowerCase()} por nombre o código BNA`}
              className="h-10 w-full rounded-lg border border-input bg-card pl-9 pr-3 text-sm outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/30"
            />
          </div>
          <p className="text-xs text-muted-foreground" aria-live="polite">
            {formatInt(shownUnits.length)} {shownUnits.length === 1 ? levelInfo.label.toLowerCase() : levelInfo.plural.toLowerCase()}
          </p>
          <ul className="max-h-64 divide-y overflow-y-auto rounded-md border">
            {shownUnits.map((f) => {
              const code = f.properties.codigo_bna
              const n = counts.unique[code] ?? 0
              const b = counts.border[code] ?? 0
              return (
                <li key={code}>
                  <button
                    type="button"
                    onClick={() => {
                      set({ selected: code })
                      p.onFitUnit(code)
                    }}
                    className="flex w-full items-center gap-3 px-3 py-2 text-left hover:bg-muted focus-visible:bg-muted focus-visible:outline-none"
                  >
                    <span className="w-12 shrink-0 font-mono text-xs text-muted-foreground">{code}</span>
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-sm">{f.properties.nombre}</span>
                      {!f.properties.rm_bna && <span className="block text-xs text-muted-foreground">Cruce adicional del borde</span>}
                    </span>
                    <span className="shrink-0 text-right text-xs text-muted-foreground">
                      {formatInt(n)} est.{b > 0 && <span className="block">+{b} en límite</span>}
                    </span>
                  </button>
                </li>
              )
            })}
            {shownUnits.length === 0 && <li className="px-3 py-4 text-center text-sm text-muted-foreground">Sin resultados</li>}
          </ul>
        </div>
      )}

      <div className="space-y-2 border-t pt-3 text-xs leading-relaxed text-muted-foreground">
        <p>
          {formatInt(counts.inRegion)} estaciones dentro de la RM
          {counts.noMatch > 0 && ` · ${formatInt(counts.noMatch)} sin coincidencia`}
          {counts.onBorder > 0 && ` · ${formatInt(counts.onBorder)} en límite, revisar`}. Cada estación se cuenta una vez.
        </p>
        {hasFilters && (
          <button type="button" onClick={clear} className="flex items-center gap-1.5 font-medium text-primary hover:underline">
            <RotateCcw className="size-3.5" aria-hidden />
            Limpiar filtros de unidades
          </button>
        )}
      </div>
    </section>
  )
}

function UnitCard({
  unit,
  stations,
  onFitUnit,
  onFitRegion,
  onSelectStation,
}: {
  unit: BasinFeature
  stations: { s: Meta['stations'][number]; border: boolean }[]
  onFitUnit: () => void
  onFitRegion: () => void
  onSelectStation: (id: string) => void
}) {
  const u = unit.properties
  const level = BASIN_LEVELS.find((l) => l.value === u.nivel)!
  return (
    <div className="space-y-3">
      <div>
        <p className="text-xs font-medium uppercase tracking-wide text-muted-foreground">{level.label}</p>
        <h3 className="text-base font-semibold leading-snug text-balance">{u.nombre}</h3>
        {!u.rm_bna && (
          <p className="mt-1 inline-flex items-center gap-1 rounded border border-dashed px-1.5 py-0.5 text-xs text-muted-foreground">
            <AlertTriangle className="size-3" aria-hidden />
            Cruce adicional del borde (no adscrita a la RM por la DGA)
          </p>
        )}
      </div>
      <dl className="grid grid-cols-2 gap-x-3 gap-y-2 text-sm">
        <div>
          <dt className="text-xs text-muted-foreground">Código BNA</dt>
          <dd className="font-mono">{u.codigo_bna}</dd>
        </div>
        <div>
          <dt className="text-xs text-muted-foreground">Estaciones</dt>
          <dd>{formatInt(stations.length)}</dd>
        </div>
        <div>
          <dt className="text-xs text-muted-foreground">Área total de la unidad</dt>
          <dd>{km2(u.area_total_km2)}</dd>
        </div>
        <div>
          <dt className="text-xs text-muted-foreground">Superficie dentro de la RM</dt>
          <dd>{km2(u.area_rm_km2)}</dd>
        </div>
      </dl>
      <div className="grid grid-cols-2 gap-2">
        <button
          type="button"
          onClick={onFitUnit}
          className="flex h-9 items-center justify-center gap-1.5 rounded-lg border border-input text-sm font-medium hover:bg-accent"
        >
          <Maximize2 className="size-3.5" aria-hidden />
          Ver unidad completa
        </button>
        <button
          type="button"
          onClick={onFitRegion}
          className="flex h-9 items-center justify-center gap-1.5 rounded-lg border border-input text-sm font-medium hover:bg-accent"
        >
          <Undo2 className="size-3.5" aria-hidden />
          Volver a la región
        </button>
      </div>
      <div>
        <p className="mb-1.5 text-xs font-semibold uppercase tracking-wide text-muted-foreground">Estaciones en la unidad</p>
        {stations.length ? (
          <ul className="max-h-56 divide-y overflow-y-auto rounded-md border">
            {stations.map(({ s, border }) => (
              <li key={s.id}>
                <button
                  type="button"
                  onClick={() => onSelectStation(s.id)}
                  className="flex w-full items-center gap-2 px-3 py-2 text-left text-sm hover:bg-muted focus-visible:bg-muted focus-visible:outline-none"
                >
                  <span className="min-w-0 flex-1 truncate">{s.n}</span>
                  {border && <span className="shrink-0 rounded border px-1.5 text-xs text-muted-foreground">En límite, revisar</span>}
                </button>
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-sm text-muted-foreground">No hay estaciones con coordenadas dentro de esta unidad.</p>
        )}
      </div>
    </div>
  )
}
