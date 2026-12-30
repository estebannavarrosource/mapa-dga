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

const longDayFmt = new Intl.DateTimeFormat('es-CL', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' })
const shortNumFmt = new Intl.DateTimeFormat('es-CL', { day: '2-digit', month: '2-digit', year: 'numeric', timeZone: 'UTC' })
const stat0 = new Intl.NumberFormat('es-CL', { maximumFractionDigits: 0 })
const stat1 = new Intl.NumberFormat('es-CL', { maximumFractionDigits: 1 })
const stat2 = new Intl.NumberFormat('es-CL', { maximumFractionDigits: 2 })
const statSig = new Intl.NumberFormat('es-CL', { maximumSignificantDigits: 3 })

/** "19 de diciembre de 2026" */
export function formatLongDay(d: number) {
  return longDayFmt.format(dayToDate(Math.floor(d)))
}

/** "19-12-2026" (formato numérico chileno) */
export function formatShortDay(d: number) {
  return shortNumFmt.format(dayToDate(Math.floor(d)))
}

/** Valor derivado (estadístico) con precisión razonable para lectura. Nunca devuelve NaN. */
export function formatStat(v: number | null | undefined) {
  if (v == null || !Number.isFinite(v)) return '—'
  const a = Math.abs(v)
  if (a === 0) return '0'
  if (a >= 1000) return stat0.format(v)
  if (a >= 10) return stat1.format(v)
  if (a >= 1) return stat2.format(v)
  return statSig.format(v)
}

export function formatPct(v: number | null | undefined, digits = 0) {
  if (v == null || !Number.isFinite(v)) return '—'
  return `${(digits ? stat1 : stat0).format(v)} %`
}

export function formatRatio(v: number) {
  return v >= 10 ? stat0.format(v) : stat1.format(v)
}

/** Día (días desde 1970) a yyyy-mm-dd y viceversa, para inputs de fecha. */
export function dayFromIso(iso: string): number | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso)
  if (!m) return null
  return Math.floor(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])) / DAY_MS)
}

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
