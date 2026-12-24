'use client'

import dynamic from 'next/dynamic'
import { useCallback, useMemo, useRef, useState } from 'react'
import useSWR from 'swr'
import { Download, Droplets, Expand } from 'lucide-react'
import { BODY_COLORS, BODY_DESCRIPTIONS, DEFAULT_FILTERS, applyFilters, fetcher } from '@/lib/data'
import { download, stationListCsv } from '@/lib/csv'
import { formatDay, formatInt } from '@/lib/format'
import type { Filters, Meta, Summary } from '@/lib/types'
import { Skeleton } from '@/components/ui/skeleton'
import type { BaseStyle, Overlays, StationCollection } from './map-view'
import { AboutDialog } from './about-dialog'
import { FiltersPanel } from './filters-panel'
import { LayerControl } from './layer-control'
import { StationDetail } from './station-detail'
import { StationSearch } from './station-search'

const MapView = dynamic(() => import('./map-view'), {
  ssr: false,
  loading: () => <Skeleton className="absolute inset-0 rounded-none" />,
})

export function Visor() {
  const { data: meta, error: metaError } = useSWR<Meta>('/data/meta.json', fetcher, { revalidateOnFocus: false })
  const { data: summary } = useSWR<Summary>('/data/summary.json', fetcher, { revalidateOnFocus: false })
  const { data: collection } = useSWR<StationCollection>('/data/stations.geojson', fetcher, {
    revalidateOnFocus: false,
  })

  const [filters, setFilters] = useState<Filters>(DEFAULT_FILTERS)
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const [base, setBase] = useState<BaseStyle>('positron')
  const [overlays, setOverlays] = useState<Overlays>({ rivers: false, boundaries: false, relief: false })
  const resetView = useRef<() => void>(() => {})
  const panelRef = useRef<HTMLElement>(null)

  const filtered = useMemo(() => (meta ? applyFilters(meta, summary, filters) : []), [meta, summary, filters])
  const visibleIds = useMemo(() => new Set(filtered.map((s) => s.id)), [filtered])
  const selected = useMemo(() => meta?.stations.find((s) => s.id === selectedId) ?? null, [meta, selectedId])
  const selectedCoords = useMemo<[number, number] | null>(
    () => (selected?.loc && selected.x != null && selected.y != null ? [selected.x, selected.y] : null),
    [selected],
  )

  const counts = useMemo(() => {
    const c: Record<string, number> = {}
    for (const s of filtered) if (s.loc) c[s.b] = (c[s.b] ?? 0) + 1
    return c
  }, [filtered])

  const onSelect = useCallback((id: string) => {
    setSelectedId(id)
    panelRef.current?.scrollIntoView({ block: 'nearest', behavior: 'smooth' })
  }, [])

  const registerReset = useCallback((fn: () => void) => {
    resetView.current = fn
  }, [])

  return (
    <div className="flex min-h-dvh flex-col lg:h-dvh">
      <header className="bg-header text-header-foreground">
        <div className="mx-auto flex max-w-[1800px] items-center gap-3 px-4 py-3">
          <span className="flex size-9 shrink-0 items-center justify-center rounded-lg bg-white/15" aria-hidden>
            <Droplets className="size-5" />
          </span>
          <div className="min-w-0 flex-1">
            <h1 className="truncate text-base font-semibold leading-tight sm:text-lg">Calidad de las aguas</h1>
            <p className="truncate text-xs text-header-foreground/75 sm:text-sm">
              {meta
                ? `${formatInt(meta.totals.stations)} estaciones · ${formatInt(meta.totals.rows)} mediciones · ${formatDay(meta.range.min)} a ${formatDay(meta.range.max)}`
                : 'Cargando datos…'}
            </p>
          </div>
          <AboutDialog meta={meta} />
        </div>
      </header>

      {metaError ? (
        <p className="p-6 text-sm text-destructive">No se pudieron cargar los datos. Intenta recargar la página.</p>
      ) : (
        <main className="mx-auto flex w-full max-w-[1800px] min-h-0 flex-1 flex-col lg:flex-row">
          <section aria-label="Mapa de estaciones" className="relative h-[58dvh] min-h-[360px] flex-1 lg:h-auto">
            {meta && collection && (
              <MapView
                collection={collection}
                visibleIds={visibleIds}
                selectedId={selectedId}
                selectedCoords={selectedCoords}
                baseStyle={base}
                overlays={overlays}
                bounds={meta.bounds}
                onSelect={onSelect}
                onResetView={registerReset}
              />
            )}
            {!(meta && collection) && <Skeleton className="absolute inset-0 rounded-none" />}

            <div className="absolute left-3 top-3 z-10 flex gap-2">
              <LayerControl base={base} onBase={setBase} overlays={overlays} onOverlays={setOverlays} />
              <button
                type="button"
                onClick={() => resetView.current()}
                className="flex h-10 items-center gap-2 rounded-lg bg-card px-3 text-sm font-medium shadow-md ring-1 ring-border hover:bg-accent focus-visible:outline-2 focus-visible:outline-ring"
              >
                <Expand className="size-4" aria-hidden />
                <span className="hidden sm:inline">Ver todo</span>
                <span className="sr-only sm:hidden">Ver todo el mapa</span>
              </button>
            </div>

            <div className="absolute bottom-6 left-3 z-10 max-w-[230px] rounded-lg bg-card/95 p-2.5 text-xs shadow-md ring-1 ring-border backdrop-blur-sm">
              <p className="mb-1.5 font-semibold">Tipo de punto</p>
              <ul className="space-y-1">
                {Object.entries(BODY_COLORS)
                  .filter(([k]) => counts[k])
                  .map(([k, color]) => (
                    <li key={k} className="flex items-center gap-2">
                      <span className="size-2.5 shrink-0 rounded-full ring-1 ring-white" style={{ background: color }} aria-hidden />
                      <span className="flex-1 leading-tight" title={BODY_DESCRIPTIONS[k]}>
                        {k}
                      </span>
                      <span className="text-muted-foreground">{formatInt(counts[k])}</span>
                    </li>
                  ))}
              </ul>
            </div>
          </section>

          <aside
            ref={panelRef}
            aria-label="Panel de búsqueda y detalle"
            className="flex w-full flex-col border-t bg-background lg:w-[400px] lg:min-h-0 lg:shrink-0 lg:border-l lg:border-t-0 xl:w-[440px]"
          >
            {meta && selected ? (
              <StationDetail
                key={selected.id}
                meta={meta}
                summary={summary}
                station={selected}
                filters={filters}
                onBack={() => setSelectedId(null)}
              />
            ) : (
              <div className="min-h-0 flex-1 space-y-5 overflow-y-auto p-4">
                {meta ? (
                  <>
                    <div>
                      <h2 className="text-base font-semibold">Explora las estaciones</h2>
                      <p className="mt-1 text-sm leading-relaxed text-muted-foreground">
                        Toca un punto del mapa o busca por nombre para ver cómo han cambiado las mediciones del agua en el tiempo.
                      </p>
                    </div>
                    <StationSearch meta={meta} onSelect={onSelect} />
                    <FiltersPanel meta={meta} filters={filters} onChange={setFilters} shown={filtered.filter((s) => s.loc).length} />
                    <div className="space-y-2 border-t pt-4">
                      <button
                        type="button"
                        onClick={() => download('estaciones-calidad-agua.csv', stationListCsv(meta, filtered))}
                        className="flex h-10 w-full items-center justify-center gap-2 rounded-lg border border-input bg-card text-sm font-medium hover:bg-accent"
                      >
                        <Download className="size-4" aria-hidden />
                        Descargar estaciones filtradas (CSV)
                      </button>
                      <p className="text-xs leading-relaxed text-muted-foreground">
                        {formatInt(meta.totals.stations - meta.totals.located)} estaciones no tienen ubicación válida en el reporte:
                        no aparecen en el mapa, pero puedes encontrarlas con el buscador.
                      </p>
                    </div>
                  </>
                ) : (
                  <div className="space-y-3">
                    <Skeleton className="h-6 w-2/3" />
                    <Skeleton className="h-11 w-full" />
                    <Skeleton className="h-40 w-full" />
                  </div>
                )}
              </div>
            )}
          </aside>
        </main>
      )}
    </div>
  )
}
