const DAY_MS = 86400000

const dateFmt = new Intl.DateTimeFormat('es-CL', {
  day: 'numeric',
  month: 'short',
  year: 'numeric',
  timeZone: 'UTC',
})
const monthYearFmt = new Intl.DateTimeFormat('es-CL', {
  month: 'short',
  year: 'numeric',
  timeZone: 'UTC',
})
const numFmt = new Intl.NumberFormat('es-CL', { maximumFractionDigits: 6 })
const intFmt = new Intl.NumberFormat('es-CL')

export const dayToDate = (d: number) => new Date(d * DAY_MS)

export function formatDay(d: number) {
  return dateFmt.format(dayToDate(d)).replace(/\./g, '')
}

export function formatMonthYear(d: number) {
  return monthYearFmt.format(dayToDate(d)).replace(/\./g, '')
}

/** Hora (UTC, tal como viene en el reporte) solo si la medición la trae */
export function formatTime(t: number) {
  const frac = t - Math.floor(t)
  if (frac < 0.0005) return ''
  const mins = Math.round(frac * 1440)
  const h = String(Math.floor(mins / 60) % 24).padStart(2, '0')
  const m = String(mins % 60).padStart(2, '0')
  return `${h}:${m}`
}

export function formatDateTime(t: number) {
  const time = formatTime(t)
  return time ? `${formatDay(Math.floor(t))}, ${time}` : formatDay(Math.floor(t))
}

export function isoDay(t: number) {
  return dayToDate(Math.floor(t)).toISOString().slice(0, 10)
}

export const formatNumber = (v: number) => numFmt.format(v)
export const formatInt = (v: number) => intFmt.format(v)

const CMP = ['', '< ', '> ']
export function formatReading(value: number | null, cmp: number, text?: string) {
  if (value == null) return text ?? '—'
  return `${CMP[cmp] ?? ''}${formatNumber(value)}`
}

export const normalize = (s: string) =>
  s
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim()

export function todayDay() {
  return Math.floor(Date.now() / DAY_MS)
}
