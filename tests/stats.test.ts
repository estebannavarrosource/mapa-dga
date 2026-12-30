import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  describe,
  madSorted,
  mean,
  median,
  percentileRank,
  quantile,
  sampleSd,
  sortedFinite,
} from '../lib/stats/core.ts'
import { countStatus, dailyMedians, fractionOf, ratio, relativeChange, scaleKind, type Obs } from '../lib/stats/series.ts'
import { mannKendall, senSlope, trendAnalysis } from '../lib/stats/trend.ts'
import { detectAnomalies, madFast, DEFAULT_ANOMALY_CONFIG } from '../lib/stats/anomalies.ts'
import { comparePeriods } from '../lib/stats/compare.ts'
import { interpretLatest } from '../lib/stats/interpret.ts'

const close = (a: number | null, b: number, eps = 1e-6) => {
  assert.ok(a != null && Math.abs(a - b) < eps, `${a} ≈ ${b}`)
}
const finiteDeep = (v: unknown): boolean => {
  if (typeof v === 'number') return Number.isFinite(v)
  if (Array.isArray(v)) return v.every(finiteDeep)
  if (v && typeof v === 'object') return Object.values(v).every((x) => x === null || finiteDeep(x))
  return v !== undefined
}

test('serie [1,2,3,4,5]', () => {
  const d = describe([1, 2, 3, 4, 5])!
  assert.equal(d.mean, 3)
  assert.equal(d.p50, 3)
  assert.equal(d.p25, 2)
  assert.equal(d.p75, 4)
  close(d.p95, 4.8)
  close(d.sd, 1.581139)
  assert.equal(d.iqr, 2)
  assert.equal(d.min, 1)
  assert.equal(d.max, 5)
})

test('serie vacía', () => {
  assert.equal(describe([]), null)
  assert.equal(mean([]), null)
  assert.equal(median([]), null)
  assert.equal(sampleSd([]), null)
  assert.equal(percentileRank([], 3), null)
})

test('serie con un único valor', () => {
  const d = describe([7])!
  assert.equal(d.n, 1)
  assert.equal(d.p5, 7)
  assert.equal(d.p95, 7)
  assert.equal(d.sd, null, 'sin desviación estándar con n < 2')
})

test('valores repetidos y empates en la posición', () => {
  const d = describe([2, 2, 2, 2])!
  assert.equal(d.sd, 0)
  assert.equal(d.iqr, 0)
  const r = percentileRank([1, 2, 2, 2, 3], 2)!
  assert.equal(r.below, 1)
  assert.equal(r.equal, 3)
  close(r.percentile, 50)
})

test('valores negativos y cero', () => {
  const d = describe([-3, -1, 0, 0, 2])!
  assert.equal(d.p50, 0)
  close(d.mean, -0.4)
  assert.equal(relativeChange(0, 5, 'ratio'), null, 'denominador cero')
  assert.equal(ratio(5, 0, 'ratio'), null)
  assert.equal(relativeChange(-2, 5, 'ratio'), null)
})

test('nunca convierte ausentes en cero', () => {
  assert.deepEqual(sortedFinite([3, NaN, 1, Infinity]), [1, 3])
  assert.equal(quantile([NaN], 0.5), null)
})

test('escalas de intervalo: sin razones para pH y temperatura', () => {
  assert.equal(scaleKind('Potencial de Hidrógeno', 'unidad pH'), 'interval')
  assert.equal(scaleKind('Temperatura', '°C'), 'interval')
  assert.equal(scaleKind('Cobre Total', 'mg/L'), 'ratio')
  assert.equal(relativeChange(7, 8, 'interval'), null)
  assert.equal(ratio(8, 7, 'interval'), null)
})

test('fracción deducida del nombre', () => {
  assert.equal(fractionOf('Cobre Total'), 'Total')
  assert.equal(fractionOf('Manganeso Disuelto'), 'Disuelta')
  assert.equal(fractionOf('Sólidos Disueltos Totales'), 'No aplica')
})

test('resultados con operadores < y > se cuentan aparte', () => {
  const obs: Obs[] = [
    { t: 1, v: 0.02, c: 1 },
    { t: 2, v: 5, c: 0 },
    { t: 3, v: 100, c: 2 },
    { t: 4, v: null, c: 0, text: 'Inodoro' },
  ]
  assert.deepEqual(countStatus(obs), { total: 4, quantified: 1, below: 1, above: 1, noInfo: 1 })
  const i = interpretLatest(obs.slice(0, 3), { label: 'Cobre Total', unit: 'mg/L', kind: 'ratio' })
  assert.equal(i.status, 'censored-high')
  assert.equal(i.ref?.n, 1)
})

test('fechas duplicadas: mediana diaria', () => {
  const d = dailyMedians([
    { t: 10.25, v: 1, c: 0 },
    { t: 10.75, v: 3, c: 0 },
    { t: 11, v: 5, c: 0 },
    { t: 11.5, v: 9, c: 1 },
  ])
  assert.deepEqual(d.map((x) => [x.day, x.value]), [
    [10, 2],
    [11, 5],
  ])
})

test('MAD rápido coincide con el cálculo directo', () => {
  const cases = [
    [1, 2, 3, 4, 100],
    [5, 5, 5, 5],
    [-10, -2, 0, 3, 3, 7, 50, 51],
    Array.from({ length: 101 }, (_, i) => Math.sin(i) * 10 + (i % 7)),
  ]
  for (const c of cases) {
    const s = sortedFinite(c)
    const med = quantile(s, 0.5)!
    close(madFast(s, med), madSorted(s, med)!, 1e-9)
  }
})

test('anomalías: referencia solo con datos anteriores y mínimo configurable', () => {
  const obs: Obs[] = Array.from({ length: 30 }, (_, i) => ({ t: i, v: 10 + (i % 3), c: 0 }))
  obs.push({ t: 30, v: 50, c: 0 })
  const found = detectAnomalies(obs, { from: 0, to: 100 }, DEFAULT_ANOMALY_CONFIG)
  const last = found.find((a) => a.t === 30)!
  assert.ok(last.methods.includes('max'))
  assert.ok(last.methods.includes('iqr'))
  assert.equal(last.ref.n, 30, 'excluye la medición evaluada')
  assert.ok(found.every((a) => a.ref.n >= 20))
  const none = detectAnomalies(obs, { from: 0, to: 100 }, { ...DEFAULT_ANOMALY_CONFIG, minN: 40 })
  assert.equal(none.length, 0)
})

test('anomalías: MAD = 0 no genera puntuación Z', () => {
  const obs: Obs[] = Array.from({ length: 25 }, (_, i) => ({ t: i, v: 4, c: 0 }))
  obs.push({ t: 25, v: 5, c: 0 })
  const found = detectAnomalies(obs, { from: 0, to: 100 }, DEFAULT_ANOMALY_CONFIG)
  assert.ok(found.every((a) => !a.methods.includes('mad')))
  assert.equal(found[0].modZ, null)
})

test('Mann-Kendall y pendiente de Sen', () => {
  const mk = mannKendall([1, 2, 3, 4, 5, 6, 7, 8, 9, 10])!
  assert.equal(mk.S, 45)
  close(mk.tau, 1)
  assert.ok(mk.p < 0.001)
  close(senSlope([0, 1, 2, 3], [1, 3, 5, 7]), 2)
  const tied = mannKendall([1, 1, 1, 1])!
  assert.equal(tied.varS, 0)
  assert.equal(tied.p, 1)
  const t = trendAnalysis(Array.from({ length: 7 }, (_, i) => ({ t: i, v: i, c: 0 })))
  assert.equal(t.status, 'insufficient')
  const up = trendAnalysis(Array.from({ length: 12 }, (_, i) => ({ t: i * 30, v: i, c: 0 })))
  assert.equal(up.status, 'increasing')
  close(up.slopePerYear, 365.25 / 30)
})

test('comparación de períodos: cambio de período y estaciones sin coincidencia', () => {
  const A = { from: 0, to: 10 }
  const B = { from: 10, to: 20 }
  const s1 = { key: '1', stationId: '1', source: 'X', obs: [{ t: 1, v: 2, c: 0 }, { t: 2, v: 4, c: 0 }, { t: 12, v: 6, c: 0 }] }
  const s2 = { key: '2', stationId: '2', source: 'X', obs: [{ t: 3, v: 10, c: 0 }] }
  const r = comparePeriods([s1, s2], A, B, { requireBoth: true, aggregation: 'all', kind: 'ratio' })
  assert.deepEqual(r.excluded, ['2'])
  assert.equal(r.a.n, 2)
  assert.equal(r.a.median, 3)
  assert.equal(r.b.median, 6)
  close(r.diff.median.pct, 100)
  assert.equal(r.diff.sd.pct, null)
  const none = comparePeriods([s2], A, B, { requireBoth: true, aggregation: 'all', kind: 'ratio' })
  assert.equal(none.a.n, 0)
  assert.equal(none.a.mean, null)
  assert.ok(none.warnings.length > 0)
  const med = comparePeriods([s1, s2], A, B, { requireBoth: false, aggregation: 'station-median', kind: 'interval' })
  assert.equal(med.a.n, 2, 'una mediana por estación')
  assert.equal(med.diff.median.pct, null, 'sin porcentajes en escalas de intervalo')
  assert.ok(finiteDeep(med.diff))
})

test('interpretación: nuevo máximo, habitual e insuficiente', () => {
  const hist: Obs[] = Array.from({ length: 40 }, (_, i) => ({ t: i, v: 0.1 + (i % 10) * 0.01, c: 0 }))
  const hi = interpretLatest([...hist, { t: 50, v: 2.4, c: 0 }], { label: 'Cobre Total', unit: 'mg/L', kind: 'ratio' })
  assert.equal(hi.status, 'new-max')
  assert.ok(hi.sentences.join(' ').includes('veces la mediana'))
  assert.ok(hi.sentences.join(' ').includes('40 mediciones'))
  const mid = interpretLatest([...hist, { t: 50, v: 0.145, c: 0 }], { label: 'Cobre Total', unit: 'mg/L', kind: 'ratio' })
  assert.equal(mid.status, 'central')
  const few = interpretLatest(hist.slice(0, 5), { label: 'Cobre Total', unit: 'mg/L', kind: 'ratio' })
  assert.equal(few.status, 'insufficient')
  const ph = interpretLatest([...hist.map((o) => ({ ...o, v: 7 + (o.v as number) })), { t: 60, v: 9, c: 0 }], {
    label: 'pH',
    unit: 'unidad pH',
    kind: 'interval',
  })
  assert.equal(ph.ratio, null)
  assert.ok(!ph.sentences.join(' ').includes('veces'))
  for (const r of [hi, mid, few, ph]) assert.ok(!r.sentences.join(' ').match(/NaN|Infinity|undefined/))
})
