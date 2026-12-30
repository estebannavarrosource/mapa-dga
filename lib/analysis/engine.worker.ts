/// <reference lib="webworker" />
/**
 * Motor estadístico en un Web Worker. Carga una sola vez los historiales por
 * estación (los mismos archivos que usa la ficha, aprovechando la caché HTTP)
 * y los guarda en arreglos columnares compactos indexados por serie
 * (estación × parámetro). La interfaz nunca recibe el conjunto completo: solo
 * los resultados agregados o las series solicitadas.
 */
import { DEFAULT_ANOMALY_CONFIG, detectAnomalies } from '../stats/anomalies'
import { describeSorted, percentileRank, sortedFinite } from '../stats/core'
import { CMP_ABOVE, CMP_BELOW, type Obs } from '../stats/series'
import { trendAnalysis } from '../stats/trend'
import type {
  AnomalyResult,
  AnomalyRow,
  CountResult,
  CoverageRow,
  DescribeRow,
  EngineInit,
  EngineMessage,
  EngineQueries,
  EngineRequest,
  HeatCell,
  HeatRow,
  LatestResult,
  LatestRow,
  OverviewResult,
  RecordRow,
  Scope,
} from './types'

type HistoryFile = { id: string; p: { k: number; r: [number, number | null, number, string?][] }[] }

const ctx = self as unknown as DedicatedWorkerGlobalScope
const post = (m: EngineMessage) => ctx.postMessage(m)

let stationOrigin: string[] = []
let stationBody: string[] = []
let T = new Float64Array(0)
let V = new Float64Array(0)
let C = new Uint8Array(0)
const texts = new Map<number, string>()
/** por serie */
let sStation: number[] = []
let sParam: number[] = []
let sStart: number[] = []
let sEnd: number[] = []
/** estación → series */
let byStation: number[][] = []
const seriesKey = new Map<number, number>()
const keyOf = (s: number, p: number) => s * 4096 + p

let ready: Promise<void> | null = null

async function load(init: EngineInit) {
  const t0 = performance.now()
  stationOrigin = init.origins
  stationBody = init.bodies
  const n = init.stationIds.length
  byStation = Array.from({ length: n }, () => [])
  const files: (HistoryFile | null)[] = new Array(n).fill(null)
  let loaded = 0
  const queue = init.stationIds.map((id, i) => [id, i] as const)
  const worker = async () => {
    while (queue.length) {
      const [id, i] = queue.shift()!
      try {
        const res = await fetch(`${init.base}/data/h/${encodeURIComponent(id)}.json`)
        if (res.ok) files[i] = (await res.json()) as HistoryFile
      } catch {
        files[i] = null
      }
      loaded++
      if (loaded % 8 === 0 || loaded === n) post({ kind: 'progress', loaded, total: n })
    }
  }
  await Promise.all(Array.from({ length: 6 }, worker))

  let total = 0
  for (const f of files) if (f) for (const p of f.p) total += p.r.length
  T = new Float64Array(total)
  V = new Float64Array(total)
  C = new Uint8Array(total)
  let k = 0
  for (let s = 0; s < n; s++) {
    const f = files[s]
    if (!f) continue
    for (const p of f.p) {
      const idx = sStation.length
      sStation.push(s)
      sParam.push(p.k)
      sStart.push(k)
      for (const r of p.r) {
        T[k] = r[0]
        V[k] = r[1] == null ? NaN : r[1]
        C[k] = r[2]
        if (r[3] != null) texts.set(k, r[3])
        k++
      }
      sEnd.push(k)
      byStation[s].push(idx)
      seriesKey.set(keyOf(s, p.k), idx)
    }
    files[s] = null
  }
  post({ kind: 'ready', records: total, ms: Math.round(performance.now() - t0) })
}

/** Primer índice de la serie con T >= x */
function lb(start: number, end: number, x: number) {
  let lo = start
  let hi = end
  while (lo < hi) {
    const m = (lo + hi) >>> 1
    if (T[m] < x) lo = m + 1
    else hi = m
  }
  return lo
}

function scopeSeries(scope: Pick<Scope, 'stations' | 'params'>) {
  const params = new Set(scope.params)
  const out: number[] = []
  for (const s of scope.stations) for (const idx of byStation[s] ?? []) if (params.has(sParam[idx])) out.push(idx)
  return out
}

const isNum = (i: number) => !Number.isNaN(V[i])
const isQ = (i: number) => C[i] === 0 && !Number.isNaN(V[i])

function obsOf(idx: number, from = -Infinity, to = Infinity): Obs[] {
  const a = lb(sStart[idx], sEnd[idx], from)
  const b = lb(sStart[idx], sEnd[idx], to)
  const out: Obs[] = new Array(b - a)
  for (let i = a; i < b; i++) {
    const text = texts.get(i)
    out[i - a] = { t: T[i], v: isNum(i) ? V[i] : null, c: C[i], ...(text ? { text } : {}) }
  }
  return out
}

const dayToYear = (d: number) => new Date(Math.floor(d) * 86400000).getUTCFullYear()

const handlers: { [K in keyof EngineQueries]: (p: EngineQueries[K]['payload']) => EngineQueries[K]['result'] } = {
  count(scope): CountResult {
    let records = 0
    const st = new Set<number>()
    const series = scopeSeries(scope)
    for (const idx of series) {
      const n = lb(sStart[idx], sEnd[idx], scope.to) - lb(sStart[idx], sEnd[idx], scope.from)
      if (n) {
        records += n
        st.add(sStation[idx])
      }
    }
    return { records, series: series.length, stations: st.size }
  },

  overview(scope): OverviewResult {
    let records = 0
    let quantified = 0
    let censored = 0
    let firstT: number | null = null
    let lastT: number | null = null
    const st = new Set<number>()
    const pa = new Set<number>()
    const org = new Map<string, number>()
    const body = new Map<string, number>()
    const years = new Map<number, number>()
    for (const idx of scopeSeries(scope)) {
      const a = lb(sStart[idx], sEnd[idx], scope.from)
      const b = lb(sStart[idx], sEnd[idx], scope.to)
      if (a === b) continue
      const s = sStation[idx]
      st.add(s)
      pa.add(sParam[idx])
      const n = b - a
      records += n
      org.set(stationOrigin[s], (org.get(stationOrigin[s]) ?? 0) + n)
      body.set(stationBody[s], (body.get(stationBody[s]) ?? 0) + n)
      if (firstT == null || T[a] < firstT) firstT = T[a]
      if (lastT == null || T[b - 1] > lastT) lastT = T[b - 1]
      for (let i = a; i < b; i++) {
        if (isQ(i)) quantified++
        else if (C[i] === CMP_BELOW || C[i] === CMP_ABOVE) censored++
        const y = dayToYear(T[i])
        years.set(y, (years.get(y) ?? 0) + 1)
      }
    }
    const desc = (m: Map<string, number>) => [...m.entries()].sort((x, y) => y[1] - x[1])
    return {
      records,
      quantified,
      censored,
      stations: st.size,
      params: pa.size,
      origins: org.size,
      firstT,
      lastT,
      byYear: [...years.entries()].sort((x, y) => x[0] - y[0]),
      byBody: desc(body),
      byOrigin: desc(org),
    }
  },

  latest(scope): LatestResult {
    const all: LatestRow[] = []
    for (const idx of scopeSeries(scope)) {
      const a = lb(sStart[idx], sEnd[idx], scope.from)
      const b = lb(sStart[idx], sEnd[idx], scope.to)
      if (a === b) continue
      const last = b - 1
      let prev = -1
      for (let i = last - 1; i >= sStart[idx]; i--) {
        if (isNum(i) && T[i] < T[last]) {
          prev = i
          break
        }
      }
      const spark: [number, number][] = []
      for (let i = last; i >= sStart[idx] && spark.length < scope.spark; i--) if (isQ(i)) spark.push([T[i], V[i]])
      spark.reverse()
      all.push({
        s: sStation[idx],
        p: sParam[idx],
        t: T[last],
        v: isNum(last) ? V[last] : null,
        c: C[last],
        text: texts.get(last) ?? null,
        pt: prev >= 0 ? T[prev] : null,
        pv: prev >= 0 ? V[prev] : null,
        pc: prev >= 0 ? C[prev] : 0,
        n: b - a,
        spark,
      })
    }
    all.sort((x, y) => y.t - x.t || x.s - y.s || x.p - y.p)
    const perStation = new Map<number, number>()
    const capped = all.filter((r) => {
      const k = (perStation.get(r.s) ?? 0) + 1
      perStation.set(r.s, k)
      return k <= scope.perStation
    })
    return { rows: capped.slice(0, scope.limit), total: capped.length }
  },

  series({ station, param }) {
    const idx = seriesKey.get(keyOf(station, param))
    return idx == null ? [] : obsOf(idx)
  },

  multi({ stations, param }) {
    return stations.map((s) => {
      const idx = seriesKey.get(keyOf(s, param))
      return { s, obs: idx == null ? [] : obsOf(idx) }
    })
  },

  heatmap(scope): HeatRow[] {
    const rows = new Map<number, HeatCell[]>()
    for (const idx of scopeSeries(scope)) {
      const a = lb(sStart[idx], sEnd[idx], scope.from)
      const b = lb(sStart[idx], sEnd[idx], scope.to)
      if (a === b) continue
      const vals: number[] = []
      let latest = -1
      for (let i = a; i < b; i++) {
        if (isQ(i)) vals.push(V[i])
        if (isNum(i)) latest = i
      }
      const d = describeSorted(sortedFinite(vals))
      let pct: number | null = null
      let refN = 0
      let refMedian: number | null = null
      let devAbs: number | null = null
      if (latest >= 0) {
        const ref: number[] = []
        for (let i = sStart[idx]; i < latest && T[i] < T[latest]; i++) if (isQ(i)) ref.push(V[i])
        const sorted = sortedFinite(ref)
        refN = sorted.length
        const rd = describeSorted(sorted)
        refMedian = rd?.p50 ?? null
        if (C[latest] === 0 && refN >= scope.minN) {
          pct = percentileRank(sorted, V[latest])?.percentile ?? null
          devAbs = refMedian != null ? V[latest] - refMedian : null
        }
      }
      const cell: HeatCell = {
        p: sParam[idx],
        n: b - a,
        nq: vals.length,
        latestT: latest >= 0 ? T[latest] : null,
        latestV: latest >= 0 ? V[latest] : null,
        latestC: latest >= 0 ? C[latest] : 0,
        median: d?.p50 ?? null,
        mean: d?.mean ?? null,
        max: d?.max ?? null,
        pct,
        refN,
        refMedian,
        devAbs,
      }
      const s = sStation[idx]
      const list = rows.get(s)
      if (list) list.push(cell)
      else rows.set(s, [cell])
    }
    return [...rows.entries()].map(([s, cells]) => ({ s, cells }))
  },

  describe(scope): DescribeRow[] {
    const out: DescribeRow[] = []
    for (const idx of scopeSeries(scope)) {
      const a = lb(sStart[idx], sEnd[idx], scope.from)
      const b = lb(sStart[idx], sEnd[idx], scope.to)
      if (a === b) continue
      const vals: number[] = []
      let below = 0
      let above = 0
      let noInfo = 0
      for (let i = a; i < b; i++) {
        if (!isNum(i)) noInfo++
        else if (C[i] === CMP_BELOW) below++
        else if (C[i] === CMP_ABOVE) above++
        else vals.push(V[i])
      }
      out.push({ s: sStation[idx], p: sParam[idx], total: b - a, used: vals.length, below, above, noInfo, d: describeSorted(sortedFinite(vals)) })
    }
    return out
  },

  coverage(scope): CoverageRow[] {
    type Acc = CoverageRow & { st: Set<number>; camp: Set<string> }
    const groups = new Map<string, Acc>()
    const get = (key: string) => {
      let g = groups.get(key)
      if (!g) {
        g = { key, first: null, last: null, stations: 0, campaigns: 0, total: 0, quantified: 0, below: 0, above: 0, noInfo: 0, st: new Set(), camp: new Set() }
        groups.set(key, g)
      }
      return g
    }
    for (const idx of scopeSeries(scope)) {
      const s = sStation[idx]
      const a = lb(sStart[idx], sEnd[idx], scope.from)
      const b = lb(sStart[idx], sEnd[idx], scope.to)
      for (let i = a; i < b; i++) {
        const key = scope.group === 'origin' ? stationOrigin[s] : scope.group === 'station' ? String(s) : String(dayToYear(T[i]))
        const g = get(key)
        g.total++
        if (!isNum(i)) g.noInfo++
        else if (C[i] === CMP_BELOW) g.below++
        else if (C[i] === CMP_ABOVE) g.above++
        else g.quantified++
        if (g.first == null || T[i] < g.first) g.first = T[i]
        if (g.last == null || T[i] > g.last) g.last = T[i]
        g.st.add(s)
        g.camp.add(`${s}|${T[i]}`)
      }
    }
    return [...groups.values()].map(({ st, camp, ...g }) => ({ ...g, stations: st.size, campaigns: camp.size }))
  },

  anomalies(scope): AnomalyResult {
    const MAX = 20000
    const rows: AnomalyRow[] = []
    const series = scopeSeries(scope)
    for (const idx of series) {
      // referencia: todo el historial anterior a la ventana; se evalúa solo dentro de ella
      const obs = obsOf(idx, -Infinity, scope.to)
      const found = detectAnomalies(obs, { from: scope.from, to: scope.to }, scope.config ?? DEFAULT_ANOMALY_CONFIG)
      for (const a of found) rows.push({ s: sStation[idx], p: sParam[idx], ...a })
    }
    rows.sort((x, y) => y.t - x.t)
    return { rows: rows.slice(0, MAX), evaluatedSeries: series.length, truncated: rows.length > MAX }
  },

  trend({ stations, param, from, to, minDates }) {
    return stations.map((s) => {
      const idx = seriesKey.get(keyOf(s, param))
      return { s, result: trendAnalysis(idx == null ? [] : obsOf(idx, from, to), { minDates }) }
    })
  },

  records(scope) {
    const rows: RecordRow[] = []
    let total = 0
    const series =
      scope.series?.map(([s, p]) => seriesKey.get(keyOf(s, p))).filter((x): x is number => x != null) ?? scopeSeries(scope)
    for (const idx of series) {
      const a = lb(sStart[idx], sEnd[idx], scope.from)
      const b = lb(sStart[idx], sEnd[idx], scope.to)
      total += b - a
      for (let i = a; i < b && rows.length < scope.limit; i++) {
        rows.push([T[i], sStation[idx], sParam[idx], isNum(i) ? V[i] : null, C[i], texts.get(i) ?? null])
      }
    }
    rows.sort((x, y) => y[0] - x[0] || x[1] - y[1] || x[2] - y[2])
    return { total, rows, truncated: total > rows.length }
  },
}

/** Cola con cancelación: si llega una solicitud más nueva en el mismo canal, la anterior se descarta sin calcular. */
const queue: EngineRequest[] = []
const latestByChannel = new Map<string, number>()
let scheduled = false

function pump() {
  scheduled = false
  const req = queue.shift()
  if (!req) return
  if (latestByChannel.get(req.channel) !== req.id) {
    post({ kind: 'cancelled', id: req.id })
  } else {
    const t0 = performance.now()
    try {
      const data = (handlers[req.type] as (p: unknown) => unknown)(req.payload)
      post({ kind: 'result', id: req.id, data, ms: Math.round(performance.now() - t0) })
    } catch (e) {
      post({ kind: 'error', id: req.id, error: e instanceof Error ? e.message : String(e) })
    }
  }
  if (queue.length) schedule()
}

function schedule() {
  if (scheduled) return
  scheduled = true
  setTimeout(pump, 0)
}

ctx.onmessage = (e: MessageEvent<EngineInit | EngineRequest>) => {
  const msg = e.data
  if ('kind' in msg && msg.kind === 'init') {
    if (!ready)
      ready = load(msg).catch((err) => {
        post({ kind: 'fatal', error: err instanceof Error ? err.message : String(err) })
      })
    return
  }
  const req = msg as EngineRequest
  latestByChannel.set(req.channel, req.id)
  queue.push(req)
  ;(ready ?? Promise.resolve()).then(schedule)
}
