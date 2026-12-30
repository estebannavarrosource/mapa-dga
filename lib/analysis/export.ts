import { download } from '../csv'
import { formatDateTime, formatShortDay } from '../format'
import type { Meta } from '../types'
import { analysisWindow, OPEN_FROM, OPEN_TO, unitLabel } from './scope'
import type { AnalysisFilters } from './types'

const esc = (v: unknown) => {
  if (v == null) return ''
  const s = typeof v === 'number' ? (Number.isFinite(v) ? String(v) : '') : String(v)
  return /[";\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s
}
export const csvRow = (cells: unknown[]) => cells.map(esc).join(';')

/** Descripción legible de los filtros aplicados, para cabeceras de exportación. */
export function describeFilters(meta: Meta, f: AnalysisFilters) {
  const w = analysisWindow(meta, f)
  const byId = new Map(meta.stations.map((s) => [s.id, s.n]))
  const lines: [string, string][] = [
    ['Organismo informante', f.origins.join(', ') || 'Todos'],
    ['Tipo de punto', f.bodies.join(', ') || 'Todos'],
    ['Estaciones', f.stations.map((id) => `${byId.get(id) ?? id} (${id})`).join(', ') || 'Todas'],
    ['Parámetro', f.param != null ? `${meta.params[f.param].label} [${unitLabel(meta.params[f.param].unit)}]` : 'Todos'],
    [
      'Período de mediciones',
      `${w.from <= OPEN_FROM ? 'inicio del registro' : formatShortDay(w.from)} a ${w.to >= OPEN_TO ? 'último registro' : formatShortDay(w.to - 1)}`,
    ],
  ]
  if (f.fractions.length) lines.push(['Fracción', f.fractions.join(', ')])
  if (f.units.length) lines.push(['Unidad', f.units.join(', ')])
  if (f.families.length) lines.push(['Familia de parámetros', f.families.join(', ')])
  return lines
}

export const METHODOLOGY =
  'Percentiles por interpolación lineal en la posición (n-1)p; desviación estándar muestral (n-1); resultados informados como < o > (bajo/sobre límite analítico) se excluyen de media, mediana, percentiles y desviación y se contabilizan aparte; los valores originales no se modifican.'

/** Descarga un CSV con cabecera de trazabilidad (filtros, fecha de generación y metodología). */
export function downloadAnalysisCsv(
  filename: string,
  title: string,
  meta: Meta,
  filters: AnalysisFilters | null,
  header: string[],
  rows: unknown[][],
  extra: [string, string][] = [],
) {
  const lines = [
    csvRow([title]),
    csvRow(['Fuente', 'Dirección General de Aguas (DGA) — Visor de Calidad de las Aguas']),
    csvRow(['Generado', formatDateTime(Date.now())]),
    ...(filters ? describeFilters(meta, filters) : []).map(([k, v]) => csvRow([k, v])),
    ...extra.map(([k, v]) => csvRow([k, v])),
    csvRow(['Metodología', METHODOLOGY]),
    '',
    csvRow(header),
    ...rows.map(csvRow),
  ]
  download(filename, lines)
}

/** Exporta a Excel usando la librería xlsx del proyecto (carga diferida). */
export async function downloadXlsx(filename: string, sheet: string, meta: Meta, filters: AnalysisFilters | null, header: string[], rows: unknown[][]) {
  const XLSX = await import('xlsx')
  const wb = XLSX.utils.book_new()
  const data = rows.map((r) => r.map((v) => (typeof v === 'number' && !Number.isFinite(v) ? null : v)))
  XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet([header, ...data]), sheet.slice(0, 31))
  const info = [
    ['Generado', formatDateTime(Date.now())],
    ...(filters ? describeFilters(meta, filters) : []),
    ['Metodología', METHODOLOGY],
  ]
  XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(info), 'Filtros y metodología')
  XLSX.writeFile(wb, filename)
}

/** Convierte un <svg> en PNG (fondo blanco) y lo descarga. */
export async function downloadSvgPng(svg: SVGSVGElement, filename: string, title?: string) {
  const rect = svg.getBoundingClientRect()
  const w = Math.max(1, Math.round(rect.width))
  const h = Math.max(1, Math.round(rect.height))
  const clone = svg.cloneNode(true) as SVGSVGElement
  clone.setAttribute('xmlns', 'http://www.w3.org/2000/svg')
  clone.setAttribute('width', String(w))
  clone.setAttribute('height', String(h))
  // resolver variables CSS a colores concretos para que el PNG no dependa de la hoja de estilos
  const src = svg.querySelectorAll('*')
  const dst = clone.querySelectorAll('*')
  src.forEach((el, i) => {
    const cs = getComputedStyle(el)
    const d = dst[i] as SVGElement
    for (const prop of ['fill', 'stroke', 'stroke-width', 'stroke-dasharray', 'opacity', 'fill-opacity', 'font-size', 'font-family', 'font-weight']) {
      d.style.setProperty(prop, cs.getPropertyValue(prop))
    }
  })
  const titleH = title ? 28 : 0
  const scale = 2
  const xml = new XMLSerializer().serializeToString(clone)
  const img = new Image()
  img.crossOrigin = 'anonymous'
  await new Promise<void>((res, rej) => {
    img.onload = () => res()
    img.onerror = () => rej(new Error('No se pudo generar la imagen'))
    img.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(xml)
  })
  const canvas = document.createElement('canvas')
  canvas.width = w * scale
  canvas.height = (h + titleH) * scale
  const ctx = canvas.getContext('2d')!
  ctx.scale(scale, scale)
  ctx.fillStyle = '#ffffff'
  ctx.fillRect(0, 0, w, h + titleH)
  if (title) {
    ctx.fillStyle = '#1f2937'
    ctx.font = '600 13px system-ui, sans-serif'
    ctx.fillText(title, 8, 18)
  }
  ctx.drawImage(img, 0, titleH, w, h)
  const a = document.createElement('a')
  a.href = canvas.toDataURL('image/png')
  a.download = filename
  a.click()
}
