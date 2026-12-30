import { normalize } from '../format.ts'
import type { Station } from '../types.ts'

export type PlaceKind = 'estacion' | 'rio' | 'cuenca' | 'subcuenca' | 'subsubcuenca' | 'region'

/** Orden de los grupos en el buscador ¿Dónde?. */
export const PLACE_KINDS: { kind: PlaceKind; label: string }[] = [
  { kind: 'estacion', label: 'Estaciones' },
  { kind: 'rio', label: 'Ríos o esteros' },
  { kind: 'cuenca', label: 'Cuencas' },
  { kind: 'subcuenca', label: 'Subcuencas' },
  { kind: 'subsubcuenca', label: 'Subsubcuencas' },
  { kind: 'region', label: 'Región' },
]

export const KIND_SINGULAR: Record<PlaceKind, string> = {
  estacion: 'Estación',
  rio: 'Río o estero',
  cuenca: 'Cuenca',
  subcuenca: 'Subcuenca',
  subsubcuenca: 'Subsubcuenca',
  region: 'Región',
}

export type Place = {
  /** `<tipo>:<clave>`; es lo que se guarda en la URL */
  id: string
  kind: PlaceKind
  label: string
  hint?: string
  /** ids de estación contenidas */
  stations: string[]
  norm: string
}

export const placeId = (kind: PlaceKind, key: string) => `${kind === 'estacion' ? 'est' : kind}:${key}`

export function placeKindOf(id: string): PlaceKind | null {
  const k = id.split(':', 1)[0]
  if (k === 'est') return 'estacion'
  return PLACE_KINDS.some((p) => p.kind === k) ? (k as PlaceKind) : null
}

/** Los lugares territoriales requieren cargar la cartografía; estaciones y ríos no. */
export const isTerritorial = (id: string | null) => {
  const k = id ? placeKindOf(id) : null
  return k != null && k !== 'estacion' && k !== 'rio'
}

export function stationPlaces(stations: readonly Station[]): Place[] {
  return stations.map((s) => ({
    id: placeId('estacion', s.id),
    kind: 'estacion',
    label: s.n,
    hint: `${s.b} · ${s.o}`,
    stations: [s.id],
    norm: normalize(`${s.n} ${s.id}`),
  }))
}

const STOP = new Set(['antes', 'despues', 'en', 'entre', 'aguas', 'junta', 'desembocadura', 'bajo', 'sobre', 'y', 'a', 'despues.'])

/** "Rio Maipo Despues de Estero Manzanito" → { key: "rio maipo", label: "Río Maipo" } */
export function riverOf(name: string): { key: string; label: string } | null {
  const tokens = name.replace(/\(.*$/, '').trim().split(/\s+/)
  const first = normalize(tokens[0] ?? '')
  if (first !== 'rio' && first !== 'estero' && first !== 'quebrada') return null
  const kept = [tokens[0]]
  for (const t of tokens.slice(1)) {
    if (STOP.has(normalize(t))) break
    kept.push(t)
  }
  if (kept.length < 2) return null
  const label = kept.map((t, i) => (i === 0 && normalize(t) === 'rio' ? 'Río' : t)).join(' ')
  return { key: normalize(kept.join(' ')), label }
}

/** Ríos y esteros deducidos del nombre de la estación, no de una capa hidrográfica. */
export function riverPlaces(stations: readonly Station[]): Place[] {
  const groups = new Map<string, { label: string; ids: string[] }>()
  for (const s of stations) {
    const r = riverOf(s.n)
    if (!r) continue
    const g = groups.get(r.key)
    if (g) g.ids.push(s.id)
    else groups.set(r.key, { label: r.label, ids: [s.id] })
  }
  return [...groups.entries()].map(([key, g]) => ({
    id: placeId('rio', key),
    kind: 'rio' as const,
    label: g.label,
    stations: g.ids,
    norm: normalize(g.label),
  }))
}

/** Coincidencia por todas las palabras escritas; primero las que empiezan con el texto. */
export function searchPlaces(places: readonly Place[], query: string, perKind = 6): Place[] {
  const q = normalize(query)
  const words = q.split(/\s+/).filter(Boolean)
  const out: Place[] = []
  for (const { kind } of PLACE_KINDS) {
    const hits = places
      .filter((p) => p.kind === kind && words.every((w) => p.norm.includes(w)))
      .map((p) => ({ p, score: !q ? 2 : p.norm.startsWith(q) ? 0 : p.norm.split(' ').some((w) => w.startsWith(words[0])) ? 1 : 2 }))
      .sort((a, b) => a.score - b.score || a.p.label.localeCompare(b.p.label, 'es'))
    out.push(...hits.slice(0, perKind).map((h) => h.p))
  }
  return out
}

/** Ids de estación del lugar; las estaciones sin ubicación nunca pertenecen a un territorio. */
export function placeStationIds(places: ReadonlyMap<string, Place>, id: string | null): string[] | null {
  if (!id) return null
  return places.get(id)?.stations ?? null
}
