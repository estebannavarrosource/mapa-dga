import { normalize } from '../format.ts'

/**
 * Parámetros que se muestran primero a la ciudadanía. Se identifican por el
 * nombre exacto del reporte (normalizado) para no depender del índice interno.
 */
const PRINCIPAL: { name: string; title: string; scientific?: string; hint: string }[] = [
  { name: 'potencial de hidrogeno', title: 'pH', scientific: 'Potencial de Hidrógeno', hint: 'Qué tan ácida o alcalina es el agua' },
  { name: 'cobre total', title: 'Cobre total', hint: 'Metal presente de forma natural y por actividad minera' },
  { name: 'arsenico total', title: 'Arsénico total', hint: 'Metaloide frecuente en aguas de origen volcánico' },
  { name: 'hierro total', title: 'Hierro total', hint: 'Metal que da color y sabor al agua en concentraciones altas' },
  { name: 'plomo total', title: 'Plomo total', hint: 'Metal tóxico a concentraciones altas' },
  { name: 'conductividad electrica', title: 'Conductividad eléctrica', hint: 'Cantidad de sales disueltas' },
  { name: 'oxigeno disuelto', title: 'Oxígeno disuelto', hint: 'Oxígeno disponible para la vida acuática' },
  { name: 'temperatura', title: 'Temperatura', hint: 'Temperatura del agua' },
  { name: 'turbiedad', title: 'Turbiedad', hint: 'Qué tan turbia o clara se ve el agua' },
]

export type ParamLike = { i: number; name: string; label: string }

/** Posición del parámetro en la lista principal; null si no es principal. */
export function principalRank(p: Pick<ParamLike, 'name'>): number | null {
  const n = normalize(p.name)
  const i = PRINCIPAL.findIndex((x) => x.name === n)
  return i < 0 ? null : i
}

/** Nombre comprensible y, cuando difiere, la denominación científica del reporte. */
export function paramDisplay(p: Pick<ParamLike, 'name' | 'label'>): { title: string; scientific: string | null; hint: string | null } {
  const rank = principalRank(p)
  if (rank == null) return { title: p.label, scientific: null, hint: null }
  const x = PRINCIPAL[rank]
  return { title: x.title, scientific: x.scientific ?? null, hint: x.hint }
}

export function principalParams<T extends ParamLike>(params: readonly T[]): T[] {
  return params
    .map((p) => [p, principalRank(p)] as const)
    .filter((x): x is readonly [T, number] => x[1] != null)
    .sort((a, b) => a[1] - b[1])
    .map((x) => x[0])
}
