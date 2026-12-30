'use client'

import { useMemo } from 'react'
import useSWR from 'swr'
import { candidateStations } from '@/lib/analysis/scope'
import {
  KIND_SINGULAR,
  isNonSpatialKind,
  placeId,
  placeKindOf,
  riverPlaces,
  stationPlaces,
  type Place,
} from '@/lib/analysis/places'
import type { AnalysisFilters } from '@/lib/analysis/types'
import {
  BASIN_LEVELS,
  CATALOG_FILE,
  REGION_LIMIT_FILE,
  assignStations,
  indexAreas,
  matchesCode,
  parseCatalog,
  pointInGeometry,
  type BasinCollection,
  type BasinLevel,
  type LimitCollection,
} from '@/lib/basins'
import { fetcher } from '@/lib/data'
import { normalize } from '@/lib/format'
import type { Meta } from '@/lib/types'

const SWR = { revalidateOnFocus: false, shouldRetryOnError: false } as const
const textFetcher = (u: string) =>
  fetch(u)
    .then((r) => {
      if (!r.ok) throw new Error(`No se pudo cargar ${u}`)
      return r.text()
    })
    .then(parseCatalog)

/** Sentinela para un lugar sin estaciones: un arreglo vacío significaría "todas". */
export const NO_STATION = '__sin_estaciones__'

/**
 * Lugares disponibles en ¿Dónde?. Estaciones y ríos salen de los metadatos;
 * cuencas, subcuencas, subsubcuencas y región, de la cartografía (el catálogo
 * liviano se descarga al abrir el buscador). No hay comunas porque la fuente
 * no informa comuna por estación ni existe una capa comunal en la aplicación.
 */
export function usePlaces(meta: Meta, enableCatalog: boolean) {
  const catalog = useSWR(enableCatalog ? CATALOG_FILE : null, textFetcher, SWR)

  return useMemo(() => {
    const places: Place[] = [...stationPlaces(meta.stations), ...riverPlaces(meta.stations)]
    const withCoords = meta.stations.some((s) => s.loc)
    if (catalog.data && withCoords) {
      places.push({
        id: placeId('region', '13'),
        kind: 'region',
        label: 'Región Metropolitana de Santiago',
        stations: [],
        norm: normalize('Region Metropolitana de Santiago RM'),
      })
      for (const e of catalog.data) {
        if (!e.rm_bna) continue
        places.push({
          id: placeId(e.nivel, e.codigo_bna),
          kind: e.nivel,
          label: e.nombre,
          hint: `BNA ${e.codigo_bna}`,
          stations: [],
          norm: normalize(`${e.nombre} ${e.codigo_bna}`),
        })
      }
    }
    return places
  }, [meta, catalog.data])
}

/** Etiqueta de un lugar a partir de su id, aunque el catálogo aún no esté cargado. */
export function usePlaceLabel(meta: Meta, id: string | null) {
  const needsCatalog = id != null && placeKindOf(id) != null && !isNonSpatialKind(placeKindOf(id))
  const places = usePlaces(meta, needsCatalog)
  return useMemo(() => {
    if (!id) return null
    const p = places.find((x) => x.id === id)
    if (p) return { label: p.label, kind: KIND_SINGULAR[p.kind] }
    return null
  }, [places, id])
}

/**
 * Ids de estación del lugar elegido. Los lugares territoriales se resuelven
 * con las coordenadas de la estación sobre los polígonos; las estaciones sin
 * coordenadas nunca se asignan a un territorio.
 */
export function usePlaceStations(meta: Meta, place: string | null) {
  const kind = place ? placeKindOf(place) : null
  const territorial = kind != null && !isNonSpatialKind(kind)
  const level = territorial && kind !== 'region' ? (kind as BasinLevel) : null
  const file = level ? BASIN_LEVELS.find((l) => l.value === level)?.file ?? null : null
  const limit = useSWR<LimitCollection>(territorial ? REGION_LIMIT_FILE : null, fetcher, SWR)
  const units = useSWR<BasinCollection>(file, fetcher, SWR)

  return useMemo(() => {
    if (!place || !kind) return { ids: null as string[] | null, loading: false, error: false }
    if (kind === 'estacion') return { ids: [place.slice(4)], loading: false, error: false }
    if (kind === 'rio' || kind === 'estero') {
      const r = riverPlaces(meta.stations).find((p) => p.id === place)
      return { ids: r?.stations ?? [], loading: false, error: false }
    }
    const error = !!limit.error || !!units.error
    if (!limit.data || (level && !units.data)) return { ids: null, loading: !error, error }
    const pts = meta.stations.filter((s) => s.loc && s.x != null && s.y != null)
    const areas = indexAreas(limit.data.features)
    if (kind === 'region') {
      const ids = pts.filter((s) => areas.some((a) => pointInGeometry([s.x as number, s.y as number], a.geometry, a.box))).map((s) => s.id)
      return { ids, loading: false, error: false }
    }
    const code = place.split(':')[1]
    const all = indexAreas((units.data as BasinCollection).features)
    const matches = assignStations(
      pts.map((s) => ({ id: s.id, x: s.x as number, y: s.y as number })),
      areas,
      all,
    )
    const ids = pts.filter((s) => matchesCode(matches.get(s.id), code)).map((s) => s.id)
    return { ids, loading: false, error: false }
  }, [place, kind, level, meta.stations, limit.data, limit.error, units.data, units.error])
}

/**
 * Filtros efectivos: el lugar se traduce a estaciones y se cruza con organismo
 * y tipo de punto, que son los filtros que dependen de él.
 */
export function useEffectiveFilters(meta: Meta, filters: AnalysisFilters) {
  const resolved = usePlaceStations(meta, filters.place)
  const effective = useMemo<AnalysisFilters>(() => {
    if (!filters.place) return filters
    if (resolved.ids == null) return { ...filters, stations: [NO_STATION] }
    const allowed = new Set(candidateStations(meta, filters).map((i) => meta.stations[i].id))
    const ids = resolved.ids.filter((id) => allowed.has(id))
    return { ...filters, stations: ids.length ? ids : [NO_STATION] }
  }, [meta, filters, resolved.ids])
  return { effective, loading: resolved.loading, error: resolved.error, placeStations: resolved.ids }
}
