import type { History, Meta, Station } from './types'
import { isoDay } from './format'

const esc = (v: unknown) => {
  const s = v == null ? '' : String(v)
  return /[",\n;]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s
}

const line = (cells: unknown[]) => cells.map(esc).join(',')

export function download(filename: string, rows: string[]) {
  const blob = new Blob(['\uFEFF' + rows.join('\n')], { type: 'text/csv;charset=utf-8' })
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = filename
  document.body.appendChild(a)
  a.click()
  a.remove()
  URL.revokeObjectURL(url)
}

export function stationListCsv(meta: Meta, stations: Station[]) {
  const originLabel = Object.fromEntries(meta.origins.map((o) => [o.id, o.label]))
  return [
    line(['id', 'estacion', 'organismo', 'tipo_cuerpo_agua', 'latitud', 'longitud', 'mediciones', 'primera_medicion', 'ultima_medicion']),
    ...stations.map((s) =>
      line([s.id, s.n, originLabel[s.o] ?? s.o, s.b, s.y ?? '', s.x ?? '', s.r, isoDay(s.f), isoDay(s.l)]),
    ),
  ]
}

export function stationDataCsv(
  meta: Meta,
  station: Station,
  history: History,
  paramIdx: number | null,
  cutoffDay: number,
) {
  const rows: string[] = [line(['estacion', 'organismo', 'parametro', 'fecha', 'hora', 'comparador', 'valor', 'unidad', 'texto'])]
  for (const p of history.p) {
    if (paramIdx != null && p.k !== paramIdx) continue
    const pm = meta.params[p.k]
    for (const r of p.r) {
      if (r[0] < cutoffDay) continue
      const frac = r[0] - Math.floor(r[0])
      const mins = Math.round(frac * 1440)
      const time = frac < 0.0005 ? '' : `${String(Math.floor(mins / 60) % 24).padStart(2, '0')}:${String(mins % 60).padStart(2, '0')}`
      rows.push(
        line([station.n, station.o, pm.label, isoDay(r[0]), time, ['', '<', '>'][r[2]] ?? '', r[1] ?? '', pm.unit, r[3] ?? '']),
      )
    }
  }
  return rows
}

export const slug = (s: string) =>
  s
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/(^-|-$)/g, '')
    .slice(0, 50)
