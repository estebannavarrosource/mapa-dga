import useSWR from 'swr'
import { fetcher } from '../data'
import { dayFromIso } from '../format'
import type { Meta } from '../types'

/** Evento de contexto, normalizado desde public/config/eventos.json */
export type ContextEvent = {
  id: string
  name: string
  start: number
  /** día de término inclusive; null si es puntual */
  end: number | null
  description: string
  /** ids de estación; vacío = todas */
  stations: string[]
  /** nombres de parámetro; vacío = todos */
  params: string[]
  source: string | null
}

type RawEvent = {
  id?: string
  nombre?: string
  inicio?: string
  termino?: string | null
  descripcion?: string
  estaciones?: string[]
  parametros?: string[]
  fuente?: string | null
}

export function parseEvents(raw: { eventos?: RawEvent[] } | undefined): ContextEvent[] {
  const out: ContextEvent[] = []
  for (const [i, e] of (raw?.eventos ?? []).entries()) {
    const start = e.inicio ? dayFromIso(e.inicio) : null
    if (start == null || !e.nombre) continue
    const end = e.termino ? dayFromIso(e.termino) : null
    out.push({
      id: e.id || `evento-${i}`,
      name: e.nombre,
      start,
      end: end != null && end >= start ? end : null,
      description: e.descripcion ?? '',
      stations: Array.isArray(e.estaciones) ? e.estaciones.map(String) : [],
      params: Array.isArray(e.parametros) ? e.parametros.map(String) : [],
      source: e.fuente ?? null,
    })
  }
  return out.sort((a, b) => b.start - a.start)
}

export function useEvents() {
  const { data } = useSWR<{ eventos?: RawEvent[] }>('/config/eventos.json', fetcher, { revalidateOnFocus: false })
  return parseEvents(data)
}

/** Eventos aplicables a una estación y parámetro concretos. */
export function eventsFor(events: ContextEvent[], meta: Meta, stationIds: string[], param: number | null) {
  const pname = param != null ? meta.params[param]?.name : null
  return events.filter(
    (e) =>
      (!e.stations.length || stationIds.some((id) => e.stations.includes(id))) &&
      (!e.params.length || (pname != null && e.params.includes(pname))),
  )
}
