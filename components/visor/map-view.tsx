'use client'

import 'maplibre-gl/dist/maplibre-gl.css'
import { useEffect, useRef } from 'react'
import type { GeoJSONSource, Map as MlMap, Popup } from 'maplibre-gl'
import { BODY_COLORS } from '@/lib/data'
import {
  BASIN_ATTRIBUTION,
  CANALS_ATTRIBUTION,
  type BasinCollection,
  type BBox,
  type CanalCollection,
  type LimitCollection,
} from '@/lib/basins'

export type BaseStyle = 'positron' | 'liberty'
export type Overlays = { rivers: boolean; boundaries: boolean; relief: boolean }
export type BasinLayer = { limit: LimitCollection | null; units: BasinCollection | null; selected: string | null }

type Feature = GeoJSON.Feature<GeoJSON.Point, { id: string; n: string; o: string; b: string }>
export type StationCollection = GeoJSON.FeatureCollection<GeoJSON.Point, Feature['properties']>

type Props = {
  collection: StationCollection
  visibleIds: Set<string>
  selectedId: string | null
  selectedCoords: [number, number] | null
  baseStyle: BaseStyle
  overlays: Overlays
  bounds: [number, number, number, number]
  onSelect: (id: string) => void
  onResetView?: (fn: () => void) => void
  basins?: BasinLayer | null
  onSelectBasin?: (code: string) => void
  fitTo?: { bounds: BBox; key: number } | null
  canals?: CanalCollection | null
}

const STYLE_URL: Record<BaseStyle, string> = {
  positron: 'https://tiles.openfreemap.org/styles/positron',
  liberty: 'https://tiles.openfreemap.org/styles/liberty',
}

const colorExpr = [
  'match',
  ['get', 'b'],
  ...Object.entries(BODY_COLORS).flatMap(([k, v]) => [k, v]),
  '#94a3b8',
] as unknown as import('maplibre-gl').ExpressionSpecification

export default function MapView(props: Props) {
  const containerRef = useRef<HTMLDivElement>(null)
  const mapRef = useRef<MlMap | null>(null)
  const popupRef = useRef<Popup | null>(null)
  const latest = useRef(props)
  latest.current = props

  const visibleCollection = (p: Props): StationCollection => ({
    type: 'FeatureCollection',
    features: p.collection.features.filter((f) => p.visibleIds.has(f.properties.id)),
  })

  const selectedCollection = (p: Props): GeoJSON.FeatureCollection => ({
    type: 'FeatureCollection',
    features: p.selectedCoords
      ? [{ type: 'Feature', properties: {}, geometry: { type: 'Point', coordinates: p.selectedCoords } }]
      : [],
  })

  useEffect(() => {
    let cancelled = false
    let created: MlMap | null = null

    ;(async () => {
      const mod = await import('maplibre-gl')
      // Algunos bundlers exponen la API en `default`, otros en el namespace.
      const maplibregl = (mod as unknown as { default?: typeof mod }).default ?? mod
      if (cancelled || !containerRef.current) return
      maplibregl.setWorkerUrl(`${window.location.origin}/maplibre/maplibre-gl-worker.mjs`)
      const p = latest.current

      const map: MlMap = new maplibregl.Map({
        container: containerRef.current,
        style: STYLE_URL[p.baseStyle],
        bounds: p.bounds,
        fitBoundsOptions: { padding: 40 },
        attributionControl: { compact: true },
        cooperativeGestures: false,
        maxZoom: 17,
      })
      created = map
      mapRef.current = map
      map.addControl(new maplibregl.NavigationControl({ showCompass: false }), 'top-right')
      map.addControl(new maplibregl.ScaleControl({ unit: 'metric' }), 'bottom-right')
      popupRef.current = new maplibregl.Popup({ closeButton: false, closeOnClick: false, offset: 12 })

      props.onResetView?.(() =>
        map.fitBounds(latest.current.bounds, { padding: 40, duration: 700 }),
      )

      const install = () => {
        const cur = latest.current
        if (!map.getSource('stations')) {
          map.addSource('stations', {
            type: 'geojson',
            data: visibleCollection(cur),
            cluster: true,
            clusterRadius: 46,
            clusterMaxZoom: 11,
          })
          map.addSource('selected', { type: 'geojson', data: selectedCollection(cur) })

          map.addLayer({
            id: 'clusters',
            type: 'circle',
            source: 'stations',
            filter: ['has', 'point_count'],
            paint: {
              'circle-color': ['step', ['get', 'point_count'], '#0f69c4', 10, '#0051a8', 40, '#003b8d'],
              'circle-radius': ['step', ['get', 'point_count'], 16, 10, 20, 40, 25],
              'circle-stroke-color': '#ffffff',
              'circle-stroke-width': 2.5,
              'circle-opacity': 0.95,
            },
          })
          map.addLayer({
            id: 'cluster-count',
            type: 'symbol',
            source: 'stations',
            filter: ['has', 'point_count'],
            layout: {
              'text-field': ['get', 'point_count_abbreviated'],
              'text-font': ['Noto Sans Bold'],
              'text-size': 13,
              'text-allow-overlap': true,
            },
            paint: { 'text-color': '#ffffff' },
          })
          map.addLayer({
            id: 'selected-halo',
            type: 'circle',
            source: 'selected',
            paint: {
              'circle-radius': 15,
              'circle-color': '#0f69c4',
              'circle-opacity': 0.18,
              'circle-stroke-color': '#0f69c4',
              'circle-stroke-width': 2,
            },
          })
          map.addLayer({
            id: 'stations-points',
            type: 'circle',
            source: 'stations',
            filter: ['!', ['has', 'point_count']],
            paint: {
              'circle-color': colorExpr,
              'circle-radius': ['interpolate', ['linear'], ['zoom'], 8, 5, 13, 8],
              'circle-stroke-color': '#ffffff',
              'circle-stroke-width': 2,
            },
          })
        }
        syncOverlays(map, latest.current.overlays)
        syncBasins(map, latest.current.basins ?? null)
        syncCanals(map, latest.current.canals ?? null)
      }

      map.on('style.load', install)

      map.on('mousemove', 'canals-hit', (e) => {
        const f = e.features?.[0]
        if (!f) return
        const onStation = map.queryRenderedFeatures(e.point, {
          layers: ['clusters', 'stations-points'].filter((l) => map.getLayer(l)),
        }).length
        if (onStation) return
        const p = f.properties as Record<string, string | number | null>
        const detail = [p.tipo, p.fuente].filter((v) => v && v !== 'null').join(' · ')
        popupRef.current
          ?.setLngLat(e.lngLat)
          .setText(`${p.nombre ?? 'Canal sin nombre'}${detail ? ` — ${detail}` : ''}`)
          .addTo(map)
      })
      map.on('mouseleave', 'canals-hit', () => popupRef.current?.remove())

      map.on('click', (e) => {
        if (!map.getLayer('basins-fill')) return
        const stationLayers = ['clusters', 'stations-points'].filter((l) => map.getLayer(l))
        if (map.queryRenderedFeatures(e.point, { layers: stationLayers }).length) return
        const hits = map.queryRenderedFeatures(e.point, { layers: ['basins-fill'] })
        // con polígonos solapados se elige el de menor área para no ocultar unidades pequeñas
        const best = hits.sort((a, b) => Number(a.properties.area_total_km2) - Number(b.properties.area_total_km2))[0]
        if (best) latest.current.onSelectBasin?.(String(best.properties.codigo_bna))
      })
      map.on('mousemove', (e) => {
        if (!map.getLayer('basins-fill')) return
        const onStation = map.queryRenderedFeatures(e.point, {
          layers: ['clusters', 'stations-points'].filter((l) => map.getLayer(l)),
        }).length
        if (onStation) return
        const hit = map.queryRenderedFeatures(e.point, { layers: ['basins-fill'] }).length > 0
        map.getCanvas().style.cursor = hit ? 'pointer' : ''
      })

      map.on('click', 'clusters', async (e) => {
        const f = map.queryRenderedFeatures(e.point, { layers: ['clusters'] })[0]
        if (!f) return
        const src = map.getSource('stations') as GeoJSONSource
        const zoom = await src.getClusterExpansionZoom(f.properties.cluster_id as number)
        map.easeTo({ center: (f.geometry as GeoJSON.Point).coordinates as [number, number], zoom: zoom + 0.5 })
      })
      map.on('click', 'stations-points', (e) => {
        const f = e.features?.[0]
        if (f) latest.current.onSelect(String(f.properties.id))
      })
      for (const layer of ['clusters', 'stations-points']) {
        map.on('mouseenter', layer, () => (map.getCanvas().style.cursor = 'pointer'))
        map.on('mouseleave', layer, () => {
          map.getCanvas().style.cursor = ''
          popupRef.current?.remove()
        })
      }
      map.on('mousemove', 'stations-points', (e) => {
        const f = e.features?.[0]
        if (!f) return
        popupRef.current
          ?.setLngLat((f.geometry as GeoJSON.Point).coordinates as [number, number])
          .setText(String(f.properties.n))
          .addTo(map)
      })
    })()

    return () => {
      cancelled = true
      created?.remove()
      mapRef.current = null
    }
    // El mapa se crea una sola vez; los demás cambios se sincronizan abajo.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  useEffect(() => {
    const map = mapRef.current
    if (!map || !map.isStyleLoaded()) return
    ;(map.getSource('stations') as GeoJSONSource | undefined)?.setData(visibleCollection(props))
  }, [props.visibleIds, props.collection]) // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    const map = mapRef.current
    if (!map) return
    ;(map.getSource('selected') as GeoJSONSource | undefined)?.setData(selectedCollection(props))
    if (props.selectedCoords) {
      map.easeTo({
        center: props.selectedCoords,
        zoom: Math.max(map.getZoom(), 11.5),
        duration: 700,
      })
    }
  }, [props.selectedCoords]) // eslint-disable-line react-hooks/exhaustive-deps

  const firstStyle = useRef(props.baseStyle)
  useEffect(() => {
    const map = mapRef.current
    if (!map || firstStyle.current === props.baseStyle) return
    firstStyle.current = props.baseStyle
    map.setStyle(STYLE_URL[props.baseStyle])
  }, [props.baseStyle])

  useEffect(() => {
    const map = mapRef.current
    if (!map || !map.isStyleLoaded()) return
    syncOverlays(map, props.overlays)
  }, [props.overlays])

  useEffect(() => {
    const map = mapRef.current
    if (!map) return
    // isStyleLoaded() es falso mientras cargan teselas; se reintenta cuando el mapa queda inactivo
    const run = () => syncBasins(map, latest.current.basins ?? null)
    if (map.isStyleLoaded()) run()
    else map.once('idle', run)
    return () => {
      map.off('idle', run)
    }
  }, [props.basins])

  useEffect(() => {
    const map = mapRef.current
    if (!map) return
    const run = () => syncCanals(map, latest.current.canals ?? null)
    if (map.isStyleLoaded()) run()
    else map.once('idle', run)
    return () => {
      map.off('idle', run)
    }
  }, [props.canals])

  useEffect(() => {
    const map = mapRef.current
    if (!map || !props.fitTo) return
    map.fitBounds(props.fitTo.bounds, { padding: 48, duration: 700, maxZoom: 13 })
  }, [props.fitTo])

  return (
    <div className="absolute inset-0">
      <div ref={containerRef} className="h-full w-full" />
    </div>
  )
}

const BASIN_LAYERS = ['basins-fill', 'basins-line', 'basins-selected', 'basins-label', 'rm-limit-line']
const EMPTY_FC: GeoJSON.FeatureCollection = { type: 'FeatureCollection', features: [] }

function syncBasins(map: MlMap, b: BasinLayer | null) {
  if (!map.getStyle()) return
  if (!b) {
    for (const id of BASIN_LAYERS) if (map.getLayer(id)) map.removeLayer(id)
    for (const id of ['basins', 'rm-limit']) if (map.getSource(id)) map.removeSource(id)
    return
  }
  // las capas temáticas se insertan bajo las estaciones para mantenerlas visibles y seleccionables
  const below = map.getLayer('clusters') ? 'clusters' : undefined
  const units = (b.units ?? EMPTY_FC) as GeoJSON.FeatureCollection
  const limit = (b.limit ?? EMPTY_FC) as GeoJSON.FeatureCollection
  const sel = b.selected ?? ''

  if (map.getSource('rm-limit')) (map.getSource('rm-limit') as GeoJSONSource).setData(limit)
  else map.addSource('rm-limit', { type: 'geojson', data: limit, attribution: BASIN_ATTRIBUTION })
  if (map.getSource('basins')) (map.getSource('basins') as GeoJSONSource).setData(units)
  else map.addSource('basins', { type: 'geojson', data: units })

  if (!map.getLayer('basins-fill'))
    map.addLayer(
      {
        id: 'basins-fill',
        type: 'fill',
        source: 'basins',
        paint: { 'fill-color': '#0f69c4', 'fill-opacity': 0.08 },
      },
      below,
    )
  map.setPaintProperty('basins-fill', 'fill-opacity', [
    'case',
    ['==', ['get', 'codigo_bna'], sel],
    0.2,
    ['==', ['get', 'rm_bna'], false],
    0.03,
    0.08,
  ])

  if (!map.getLayer('basins-line'))
    map.addLayer(
      {
        id: 'basins-line',
        type: 'line',
        source: 'basins',
        paint: {
          'line-color': '#0051a8',
          'line-width': ['interpolate', ['linear'], ['zoom'], 7, 0.8, 12, 1.6],
          'line-opacity': 0.75,
        },
      },
      below,
    )
  if (!map.getLayer('rm-limit-line'))
    map.addLayer(
      {
        id: 'rm-limit-line',
        type: 'line',
        source: 'rm-limit',
        paint: { 'line-color': '#1f2937', 'line-width': 1.6, 'line-dasharray': [4, 2], 'line-opacity': 0.8 },
      },
      below,
    )
  if (!map.getLayer('basins-selected'))
    map.addLayer(
      {
        id: 'basins-selected',
        type: 'line',
        source: 'basins',
        paint: { 'line-color': '#003b8d', 'line-width': 3.5 },
      },
      below,
    )
  map.setFilter('basins-selected', ['==', ['get', 'codigo_bna'], sel])

  if (!map.getLayer('basins-label'))
    map.addLayer(
      {
        id: 'basins-label',
        type: 'symbol',
        source: 'basins',
        minzoom: 7.5,
        layout: {
          'text-field': ['get', 'codigo_bna'],
          'text-font': ['Noto Sans Bold'],
          'text-size': 11,
          'symbol-placement': 'point',
        },
        paint: { 'text-color': '#003b8d', 'text-halo-color': '#ffffff', 'text-halo-width': 1.6 },
      },
      below,
    )
}

const CANAL_LAYERS = ['canals-line', 'canals-hit', 'canals-label']

function syncCanals(map: MlMap, canals: CanalCollection | null) {
  if (!map.getStyle()) return
  if (!canals) {
    for (const id of CANAL_LAYERS) if (map.getLayer(id)) map.removeLayer(id)
    if (map.getSource('canals')) map.removeSource('canals')
    return
  }
  const below = map.getLayer('clusters') ? 'clusters' : undefined
  if (map.getSource('canals')) (map.getSource('canals') as GeoJSONSource).setData(canals)
  else map.addSource('canals', { type: 'geojson', data: canals, attribution: CANALS_ATTRIBUTION })

  const isMatriz = ['==', ['get', 'tipo'], 'Matriz'] as unknown as import('maplibre-gl').ExpressionSpecification
  if (!map.getLayer('canals-line'))
    map.addLayer(
      {
        id: 'canals-line',
        type: 'line',
        source: 'canals',
        layout: { 'line-cap': 'round', 'line-join': 'round' },
        paint: {
          'line-color': ['case', isMatriz, '#0e7490', '#22a3c4'],
          'line-width': ['interpolate', ['linear'], ['zoom'], 8, ['case', isMatriz, 1.2, 0.6], 14, ['case', isMatriz, 3.2, 1.8]],
          'line-opacity': 0.9,
        },
      },
      below,
    )
  // línea transparente más ancha para que el puntero detecte canales finos
  if (!map.getLayer('canals-hit'))
    map.addLayer(
      { id: 'canals-hit', type: 'line', source: 'canals', paint: { 'line-color': '#000000', 'line-opacity': 0, 'line-width': 10 } },
      below,
    )
  if (!map.getLayer('canals-label'))
    map.addLayer(
      {
        id: 'canals-label',
        type: 'symbol',
        source: 'canals',
        minzoom: 12,
        layout: {
          'symbol-placement': 'line',
          'text-field': ['coalesce', ['get', 'nombre'], ''],
          'text-font': ['Noto Sans Regular'],
          'text-size': 11,
        },
        paint: { 'text-color': '#0e5568', 'text-halo-color': '#ffffff', 'text-halo-width': 1.4 },
      },
      below,
    )
}

function syncOverlays(map: MlMap, o: Overlays) {
  const style = map.getStyle()
  if (!style) return
  const vectorSource = Object.entries(style.sources).find(([, s]) => s.type === 'vector')?.[0]
  const before = map.getLayer('clusters') ? 'clusters' : undefined
  const firstSymbol = style.layers.find((l) => l.type === 'symbol')?.id
  const labelAnchor = firstSymbol ?? before

  const toggle = (id: string, on: boolean, add: () => void) => {
    if (on && !map.getLayer(id)) add()
    if (!on && map.getLayer(id)) map.removeLayer(id)
  }

  if (!map.getSource('relief-dem')) {
    map.addSource('relief-dem', {
      type: 'raster-dem',
      tiles: ['https://s3.amazonaws.com/elevation-tiles-prod/terrarium/{z}/{x}/{y}.png'],
      tileSize: 256,
      maxzoom: 15,
      encoding: 'terrarium',
      attribution: 'Relieve: Mapzen / AWS Terrain Tiles',
    })
  }

  toggle('ov-relief', o.relief, () =>
    map.addLayer(
      {
        id: 'ov-relief',
        type: 'hillshade',
        source: 'relief-dem',
        paint: {
          'hillshade-exaggeration': 0.55,
          'hillshade-shadow-color': '#3b4f66',
          'hillshade-highlight-color': '#ffffff',
          'hillshade-accent-color': '#5b7390',
        },
      },
      labelAnchor,
    ),
  )

  if (vectorSource) {
    toggle('ov-boundaries', o.boundaries, () =>
      map.addLayer(
        {
          id: 'ov-boundaries',
          type: 'line',
          source: vectorSource,
          'source-layer': 'boundary',
          minzoom: 5,
          filter: ['all', ['>=', ['get', 'admin_level'], 4], ['<=', ['get', 'admin_level'], 8], ['!=', ['get', 'maritime'], 1]],
          paint: {
            'line-color': '#5b6f87',
            'line-width': ['interpolate', ['linear'], ['zoom'], 6, 0.8, 12, 1.6],
            'line-dasharray': [3, 2],
            'line-opacity': 0.85,
          },
        },
        labelAnchor,
      ),
    )
    toggle('ov-rivers', o.rivers, () =>
      map.addLayer(
        {
          id: 'ov-rivers',
          type: 'line',
          source: vectorSource,
          'source-layer': 'waterway',
          minzoom: 7,
          paint: {
            'line-color': '#1565c0',
            'line-width': [
              'interpolate',
              ['linear'],
              ['zoom'],
              7,
              ['match', ['get', 'class'], 'river', 1.4, 0.4],
              14,
              ['match', ['get', 'class'], 'river', 4, 1.6],
            ],
            'line-opacity': 0.9,
          },
        },
        labelAnchor,
      ),
    )
  }
}
