import type { AnomalyConfig, AnomalyMethod, AnomalyReference } from '../stats/anomalies'
import type { Describe } from '../stats/core'
import type { Obs } from '../stats/series'
import type { TrendResult } from '../stats/trend'

export type AnalysisTab = 'resumen' | 'comparar' | 'calor' | 'avanzado'

export type AnalysisPeriod = 'all' | '30d' | '1y' | '5y' | '10y' | 'custom'

/** Filtros globales del módulo de análisis (independientes del filtro de antigüedad del mapa). */
export type AnalysisFilters = {
  origins: string[]
  bodies: string[]
  stations: string[]
  param: number | null
  period: AnalysisPeriod
  /** días desde 1970, solo con period = 'custom' */
  from: number | null
  to: number | null
  fractions: string[]
  units: string[]
  families: string[]
}

export const EMPTY_ANALYSIS_FILTERS: AnalysisFilters = {
  origins: [],
  bodies: [],
  stations: [],
  param: null,
  period: 'all',
  from: null,
  to: null,
  fractions: [],
  units: [],
  families: [],
}

/** Alcance resuelto que se envía al motor: índices y ventana [from, to). */
export type Scope = {
  stations: number[]
  params: number[]
  from: number
  to: number
}

export type OverviewResult = {
  records: number
  quantified: number
  censored: number
  stations: number
  params: number
  origins: number
  firstT: number | null
  lastT: number | null
  byYear: [number, number][]
  byBody: [string, number][]
  byOrigin: [string, number][]
}

export type CountResult = { records: number; series: number; stations: number }

export type SeriesPayload = { station: number; param: number }

export type HeatCell = {
  p: number
  /** mediciones en la ventana (todas) */
  n: number
  /** cuantificadas en la ventana */
  nq: number
  latestT: number | null
  latestV: number | null
  latestC: number
  median: number | null
  mean: number | null
  max: number | null
  /** percentil histórico (rango medio) de la última medición; null si censurada */
  pct: number | null
  /** observaciones cuantificadas anteriores a la última */
  refN: number
  refMedian: number | null
  /** desviación respecto de la mediana histórica en unidades de la serie */
  devAbs: number | null
}

export type HeatRow = { s: number; cells: HeatCell[] }

export type DescribeRow = {
  s: number
  p: number
  total: number
  used: number
  below: number
  above: number
  noInfo: number
  d: Describe | null
}

export type CoverageGroup = 'origin' | 'station' | 'year'

export type CoverageRow = {
  key: string
  first: number | null
  last: number | null
  stations: number
  /** campañas: combinaciones únicas estación + fecha-hora (no existe identificador de muestra) */
  campaigns: number
  total: number
  quantified: number
  below: number
  above: number
  noInfo: number
}

export type AnomalyRow = {
  s: number
  p: number
  t: number
  v: number
  methods: AnomalyMethod[]
  direction: 'high' | 'low'
  ref: AnomalyReference
  modZ: number | null
  prev: { t: number; v: number } | null
}

export type AnomalyResult = { rows: AnomalyRow[]; evaluatedSeries: number; truncated: boolean }

export type TrendRow = { s: number; result: TrendResult }

/** [t, estación, parámetro, valor, comparador, texto] */
export type RecordRow = [number, number, number, number | null, number, string | null]

export type RecordsResult = { total: number; rows: RecordRow[]; truncated: boolean }

export type EngineQueries = {
  count: { payload: Scope; result: CountResult }
  overview: { payload: Scope; result: OverviewResult }
  series: { payload: SeriesPayload; result: Obs[] }
  multi: { payload: { stations: number[]; param: number }; result: { s: number; obs: Obs[] }[] }
  heatmap: { payload: Scope & { minN: number }; result: HeatRow[] }
  describe: { payload: Scope; result: DescribeRow[] }
  coverage: { payload: Scope & { group: CoverageGroup }; result: CoverageRow[] }
  anomalies: { payload: Scope & { config: AnomalyConfig }; result: AnomalyResult }
  trend: { payload: { stations: number[]; param: number; from: number; to: number; minDates: number }; result: TrendRow[] }
  records: { payload: Scope & { limit: number; series?: [number, number][] }; result: RecordsResult }
}

export type QueryType = keyof EngineQueries

export type EngineRequest = { id: number; channel: string; type: QueryType; payload: unknown }

export type EngineMessage =
  | { kind: 'progress'; loaded: number; total: number }
  | { kind: 'ready'; records: number; ms: number }
  | { kind: 'fatal'; error: string }
  | { kind: 'result'; id: number; data: unknown; ms: number }
  | { kind: 'cancelled'; id: number }
  | { kind: 'error'; id: number; error: string }

export type EngineInit = { kind: 'init'; stationIds: string[]; origins: string[]; bodies: string[]; base: string }
