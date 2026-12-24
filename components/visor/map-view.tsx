'use client'

import 'maplibre-gl/dist/maplibre-gl.css'
import { useEffect, useRef } from 'react'
import type { GeoJSONSource, Map as MlMap, Popup } from 'maplibre-gl'
import { BODY_COLORS } from '@/lib/data'

export type BaseStyle = 'positron' | 'liberty'
export type Overlays = { rivers: boolean; boundaries: boolean; relief: boolean }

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
              'circle-color': ['step', ['get', 'point_count'], '#2f6fb3', 10, '#1b4f8f', 40, '#0b3d78'],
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
              'circle-color': '#0b5cad',
              'circle-opacity': 0.18,
              'circle-stroke-color': '#0b5cad',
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
      }

      map.on('style.load', install)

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

  return (
    <div className="absolute inset-0">
      <div ref={containerRef} className="h-full w-full" />
    </div>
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
