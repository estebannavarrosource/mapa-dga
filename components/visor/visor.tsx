'use client'

import dynamic from 'next/dynamic'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import useSWR from 'swr'
import { ChartColumn, Download, Droplets, Expand, Map as MapIcon } from 'lucide-react'
import { parseViewState, serializeViewState, type ViewState } from '@/lib/analysis/scope'
import { EMPTY_ANALYSIS_FILTERS, type AnalysisFilters, type AnalysisTab } from '@/lib/analysis/types'
import { cn } from '@/lib/utils'
import { BODY_COLORS, BODY_DESCRIPTIONS, DEFAULT_FILTERS, applyFilters, fetcher, referenceDay } from '@/lib/data'
import { download, stationListCsv } from '@/lib/csv'
import { formatDay, formatInt } from '@/lib/format'
import type { Filters, Meta, Summary } from '@/lib/types'
import { Skeleton } from '@/components/ui/skeleton'
import {
  BASIN_LEVELS,
  CATALOG_FILE,
  DEFAULT_BASIN_STATE,
  REGION_LIMIT_FILE,
  assignStations,
  bbox,
  indexAreas,
  matchesCode,
  parseCatalog,
  unionBBox,
  visibleUnits,
  CANALS_FILE,
  type BasinCollection,
  type BasinState,
  type CanalCollection,
  type BBox,
  type LimitCollection,
} from '@/lib/basins'
import type { BaseStyle, BasinLayer, Overlays, StationCollection } from './map-view'
import { AboutDialog } from './about-dialog'
import { BasinsPanel } from './basins-panel'
import { FiltersPanel } from './filters-panel'
import { LayerControl } from './layer-control'
import { StationDetail } from './station-detail'
import { StationSearch } from './station-search'

const MapView = dynamic(() => import('./map-view'), {
  ssr: false,
  loading: () => <Skeleton className="absolute inset-0 rounded-none" />,
})

// El módulo estadístico se descarga solo al abrir la vista de análisis.
const AnalysisView = dynamic(() => import('@/components/analysis/analysis-view'), {
  ssr: false,
  loading: () => (
    <div className="mx-auto w-full max-w-[1800px] p-4" role="status">
      <Skeleton className="h-10 w-full" />
      <Skeleton className="mt-4 h-64 w-full" />
    </div>
  ),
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

  // Capa de unidades hidrográficas: cada archivo se descarga solo al activarla y por nivel.
  const [basin, setBasin] = useState<BasinState>(DEFAULT_BASIN_STATE)
  const [fitTo, setFitTo] = useState<{ bounds: BBox; key: number } | null>(null)
  const swrOpts = { revalidateOnFocus: false, shouldRetryOnError: false }
  const levelFile = BASIN_LEVELS.find((l) => l.value === basin.level)!.file
  const limitSwr = useSWR<LimitCollection>(basin.active ? REGION_LIMIT_FILE : null, fetcher, swrOpts)
  const unitsSwr = useSWR<BasinCollection>(basin.active ? levelFile : null, fetcher, swrOpts)
  const catalogSwr = useSWR(
    basin.active ? CATALOG_FILE : null,
    (u: string) =>
      fetch(u).then((r) => {
        if (!r.ok) throw new Error(`No se pudo cargar ${u}`)
        return r.text()
      }).then(parseCatalog),
    swrOpts,
  )
  const [canalsOn, setCanalsOn] = useState(false)
  const canalsSwr = useSWR<CanalCollection>(canalsOn ? CANALS_FILE : null, fetcher, swrOpts)
  const levelUnits = unitsSwr.data?.features
  const limitAreas = useMemo(() => (limitSwr.data ? indexAreas(limitSwr.data.features) : []), [limitSwr.data])
  const matchUnits = useMemo(
    () => (levelUnits ? indexAreas(visibleUnits(levelUnits, { level: basin.level, includeBorder: basin.includeBorder, cuenca: null, subcuenca: null })) : []),
    [levelUnits, basin.level, basin.includeBorder],
  )
  const basinMatches = useMemo(() => {
    if (!basin.active || !meta || !limitAreas.length || !matchUnits.length) return new Map()
    const pts = meta.stations.filter((s) => s.loc && s.x != null && s.y != null).map((s) => ({ id: s.id, x: s.x!, y: s.y! }))
    return assignStations(pts, limitAreas, matchUnits)
  }, [basin.active, meta, limitAreas, matchUnits])
  const shownUnits = useMemo(() => (levelUnits ? visibleUnits(levelUnits, basin) : []), [levelUnits, basin])
  const basinCodes = useMemo(() => {
    if (!basin.active || !levelUnits) return null
    if (basin.selected) return [basin.selected]
    if (basin.cuenca || basin.subcuenca) return shownUnits.map((f) => f.properties.codigo_bna)
    return null
  }, [basin.active, basin.selected, basin.cuenca, basin.subcuenca, levelUnits, shownUnits])
  const basinLayer = useMemo<BasinLayer | null>(
    () =>
      basin.active
        ? { limit: limitSwr.data ?? null, units: { type: 'FeatureCollection', features: shownUnits }, selected: basin.selected }
        : null,
    [basin.active, basin.selected, limitSwr.data, shownUnits],
  )
  const fitUnit = useCallback(
    (code: string) => {
      const f = levelUnits?.find((u) => u.properties.codigo_bna === code)
      if (f) setFitTo({ bounds: bbox(f.geometry), key: Date.now() })
    },
    [levelUnits],
  )
  const fitRegion = useCallback(() => {
    const b = unionBBox(limitAreas.map((a) => a.box))
    if (b) setFitTo({ bounds: b, key: Date.now() })
  }, [limitAreas])
  const regionFitted = useRef(false)
  useEffect(() => {
    if (basin.active && limitAreas.length && !regionFitted.current) {
      regionFitted.current = true
      fitRegion()
    }
    if (!basin.active) regionFitted.current = false
  }, [basin.active, limitAreas, fitRegion])

  const filtered = useMemo(() => {
    const base = meta ? applyFilters(meta, summary, filters) : []
    if (!basinCodes) return base
    return base.filter((s) => basinCodes.some((c) => matchesCode(basinMatches.get(s.id), c)))
  }, [meta, summary, filters, basinCodes, basinMatches])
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

  const [view, setView] = useState<ViewState['view']>('mapa')
  const [tab, setTab] = useState<AnalysisTab>('consulta')
  const [aFilters, setAFilters] = useState<AnalysisFilters>(EMPTY_ANALYSIS_FILTERS)
  const [compare, setCompare] = useState<string[]>([])
  const urlLoaded = useRef(false)

  useEffect(() => {
    const s = parseViewState(window.location.search)
    setView(s.view)
    setTab(s.tab)
    setAFilters(s.filters)
    setCompare(s.compare)
    const sel = new URLSearchParams(window.location.search).get('sel')
    if (sel) setSelectedId(sel)
    urlLoaded.current = true
  }, [])

  useEffect(() => {
    if (!urlLoaded.current) return
    const q = serializeViewState({ view, tab, filters: aFilters, compare })
    const p = new URLSearchParams(q)
    if (selectedId) p.set('sel', selectedId)
    const str = p.toString()
    window.history.replaceState(null, '', `${window.location.pathname}${str ? `?${str}` : ''}`)
  }, [view, tab, aFilters, compare, selectedId])

  const goView = useCallback((v: ViewState['view']) => {
    setView(v)
    // el mapa permanece montado: al volver se recalcula su tamaño conservando posición y zoom
    if (v === 'mapa') requestAnimationFrame(() => window.dispatchEvent(new Event('resize')))
    window.scrollTo({ top: 0 })
  }, [])

  const analyzeStation = useCallback(
    (id: string, param: number | null) => {
      setAFilters((f) => ({ ...f, stations: [id], param: param ?? f.param }))
      setTab('consulta')
      goView('analisis')
    },
    [goView],
  )

  const toggleCompare = useCallback((id: string) => {
    setCompare((c) => (c.includes(id) ? c.filter((x) => x !== id) : [...c, id]))
  }, [])

  const showOnMap = useCallback(
    (id: string) => {
      setSelectedId(id)
      goView('mapa')
    },
    [goView],
  )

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
                ? `${formatInt(meta.totals.stations)} estaciones · ${formatInt(meta.totals.rows)} mediciones · ${formatDay(meta.range.min)} a ${formatDay(referenceDay(meta))}`
                : 'Cargando datos…'}
            </p>
          </div>
          <nav aria-label="Vistas principales" className="hidden sm:block">
            <ViewSwitch view={view} onView={goView} />
          </nav>
          <AboutDialog meta={meta} />
        </div>
        <nav aria-label="Vistas principales" className="px-4 pb-3 sm:hidden">
          <ViewSwitch view={view} onView={goView} />
        </nav>
      </header>

      {metaError ? (
        <p className="p-6 text-sm text-destructive">No se pudieron cargar los datos. Intenta recargar la página.</p>
      ) : (
        <>
        {view === 'analisis' && meta && (
          <main className="flex min-h-0 flex-1 flex-col overflow-y-auto bg-background">
            <AnalysisView
              meta={meta}
              summary={summary}
              tab={tab}
              onTab={setTab}
              filters={aFilters}
              onFilters={setAFilters}
              compare={compare}
              onCompare={setCompare}
              onShowOnMap={showOnMap}
            />
          </main>
        )}
        <main
          hidden={view !== 'mapa'}
          className={cn('mx-auto w-full max-w-[1800px] min-h-0 flex-1 flex-col lg:flex-row', view === 'mapa' ? 'flex' : 'hidden')}
        >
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
                basins={basinLayer}
                onSelectBasin={(code) => {
                  setSelectedId(null)
                  setBasin((s) => ({ ...s, selected: code }))
                }}
                fitTo={fitTo}
                canals={canalsOn ? (canalsSwr.data ?? null) : null}
              />
            )}
            {!(meta && collection) && <Skeleton className="absolute inset-0 rounded-none" />}

            <div className="absolute left-3 top-3 z-10 flex gap-2">
              <LayerControl
                base={base}
                onBase={setBase}
                overlays={overlays}
                onOverlays={setOverlays}
                basins={basin.active}
                onBasins={(on) => {
                  setBasin((s) => (on ? { ...s, active: true } : { ...s, active: false, cuenca: null, subcuenca: null, selected: null }))
                  if (on) setSelectedId(null)
                }}
                canals={canalsOn}
                onCanals={setCanalsOn}
                canalsError={Boolean(canalsSwr.error)}
              />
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
                onAnalyze={(p) => analyzeStation(selected.id, p)}
                onCompare={() => toggleCompare(selected.id)}
                inComparison={compare.includes(selected.id)}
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
                    {basin.active && (
                      <BasinsPanel
                        meta={meta}
                        state={basin}
                        onChange={setBasin}
                        catalog={catalogSwr.data}
                        units={levelUnits}
                        loading={!levelUnits && !unitsSwr.error}
                        error={Boolean(unitsSwr.error || limitSwr.error)}
                        onRetry={() => {
                          unitsSwr.mutate()
                          limitSwr.mutate()
                          catalogSwr.mutate()
                        }}
                        matches={basinMatches}
                        onSelectStation={onSelect}
                        onFitUnit={fitUnit}
                        onFitRegion={fitRegion}
                      />
                    )}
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
        </>
      )}
    </div>
  )
}

function ViewSwitch({ view, onView }: { view: ViewState['view']; onView: (v: ViewState['view']) => void }) {
  const items: { value: ViewState['view']; label: string; Icon: typeof MapIcon }[] = [
    { value: 'mapa', label: 'Mapa', Icon: MapIcon },
    { value: 'analisis', label: 'Análisis estadístico', Icon: ChartColumn },
  ]
  return (
    <div className="flex rounded-lg bg-white/10 p-0.5">
      {items.map(({ value, label, Icon }) => (
        <button
          key={value}
          type="button"
          aria-current={view === value ? 'page' : undefined}
          onClick={() => onView(value)}
          className={cn(
            'flex h-8 flex-1 items-center justify-center gap-1.5 whitespace-nowrap rounded-md px-3 text-sm font-medium focus-visible:outline-2 focus-visible:outline-header-foreground',
            view === value ? 'bg-card text-primary' : 'text-header-foreground/85 hover:bg-white/10',
          )}
        >
          <Icon className="size-4" aria-hidden />
          {label}
        </button>
      ))}
    </div>
  )
}
