'use client'

import { useSyncExternalStore } from 'react'
import useSWR from 'swr'
import type { Meta } from '../types'
import type { EngineInit, EngineMessage, EngineQueries, QueryType } from './types'

export type EngineStatus =
  | { state: 'idle' }
  | { state: 'loading'; loaded: number; total: number }
  | { state: 'ready'; records: number; ms: number }
  | { state: 'error'; error: string }

type Pending = { resolve: (v: unknown) => void; reject: (e: Error) => void }

let worker: Worker | null = null
let status: EngineStatus = { state: 'idle' }
let seq = 0
const pending = new Map<number, Pending>()
const typeById = new Map<number, string>()
const listeners = new Set<() => void>()
/** últimas duraciones de cálculo, para el panel de rendimiento */
export const timings: { type: string; ms: number }[] = []

function setStatus(s: EngineStatus) {
  status = s
  for (const l of listeners) l()
}

export class CancelledError extends Error {
  constructor() {
    super('cancelled')
  }
}

/** Inicia el motor (una sola vez). Reutiliza el meta ya cargado por el mapa. */
export function startEngine(meta: Meta) {
  if (worker) return
  worker = new Worker(new URL('./engine.worker.ts', import.meta.url), { type: 'module' })
  worker.onmessage = (e: MessageEvent<EngineMessage>) => {
    const m = e.data
    if (m.kind === 'progress') setStatus({ state: 'loading', loaded: m.loaded, total: m.total })
    else if (m.kind === 'ready') setStatus({ state: 'ready', records: m.records, ms: m.ms })
    else if (m.kind === 'fatal') setStatus({ state: 'error', error: m.error })
    else {
      const p = pending.get(m.id)
      pending.delete(m.id)
      if (!p) return
      if (m.kind === 'result') {
        timings.push({ type: typeById.get(m.id) ?? '?', ms: m.ms })
        if (timings.length > 50) timings.shift()
        p.resolve(m.data)
      } else if (m.kind === 'cancelled') p.reject(new CancelledError())
      else p.reject(new Error(m.error))
      typeById.delete(m.id)
    }
  }
  worker.onerror = (e) => setStatus({ state: 'error', error: e.message || 'Error en el motor de análisis' })
  const init: EngineInit = {
    kind: 'init',
    base: '',
    stationIds: meta.stations.map((s) => s.id),
    origins: meta.stations.map((s) => s.o),
    bodies: meta.stations.map((s) => s.b),
  }
  setStatus({ state: 'loading', loaded: 0, total: meta.stations.length })
  worker.postMessage(init)
}

export function query<K extends QueryType>(type: K, payload: EngineQueries[K]['payload'], channel: string = type) {
  if (!worker) return Promise.reject(new Error('Motor no iniciado'))
  const id = ++seq
  typeById.set(id, type)
  return new Promise<EngineQueries[K]['result']>((resolve, reject) => {
    pending.set(id, { resolve: resolve as (v: unknown) => void, reject })
    worker!.postMessage({ id, channel, type, payload })
  })
}

export function useEngineStatus() {
  return useSyncExternalStore(
    (cb) => {
      listeners.add(cb)
      return () => listeners.delete(cb)
    },
    () => status,
    () => status,
  )
}

/**
 * Consulta memorizada por SWR (clave = tipo + parámetros). Las solicitudes
 * obsoletas del mismo canal se descartan en el worker sin calcularse.
 */
export function useQuery<K extends QueryType>(
  type: K,
  payload: EngineQueries[K]['payload'] | null,
  channel: string = type,
) {
  const ready = useEngineStatus().state === 'ready'
  const key = ready && payload ? ['engine', type, JSON.stringify(payload)] : null
  return useSWR<EngineQueries[K]['result']>(key, () => query(type, payload as EngineQueries[K]['payload'], channel), {
    revalidateOnFocus: false,
    revalidateIfStale: false,
    keepPreviousData: true,
    shouldRetryOnError: (err) => !(err instanceof CancelledError),
    errorRetryCount: 1,
    onErrorRetry: (err, _k, _c, revalidate, { retryCount }) => {
      if (err instanceof CancelledError || retryCount > 1) return
      setTimeout(() => revalidate({ retryCount }), 50)
    },
  })
}
