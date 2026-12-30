'use client'

import { useEffect, useState } from 'react'
import { Check as CheckIcon, Link2 } from 'lucide-react'
import { startEngine, useEngineStatus } from '@/lib/analysis/client'
import { useEvents } from '@/lib/analysis/events'
import type { AnalysisFilters, AnalysisTab } from '@/lib/analysis/types'
import { formatInt } from '@/lib/format'
import type { Meta, Summary } from '@/lib/types'
import { cn } from '@/lib/utils'
import { AdvancedTab } from './advanced-tab'
import { CompareTab } from './compare-tab'
import { FilterBar } from './filter-bar'
import { ConsultaTab } from './consulta-tab'
import { useEffectiveFilters } from './use-places'
import { Notice } from './shared'

const TABS: { value: AnalysisTab; label: string }[] = [
  { value: 'consulta', label: 'Consulta' },
  { value: 'comparar', label: 'Comparar' },
  { value: 'avanzado', label: 'Análisis avanzado' },
]

type Props = {
  meta: Meta
  summary: Summary | undefined
  tab: AnalysisTab
  onTab: (t: AnalysisTab) => void
  filters: AnalysisFilters
  onFilters: (f: AnalysisFilters) => void
  compare: string[]
  onCompare: (ids: string[]) => void
  onShowOnMap: (id: string) => void
}

export default function AnalysisView({ meta, summary, tab, onTab, filters, onFilters, compare, onCompare, onShowOnMap }: Props) {
  useEffect(() => startEngine(meta), [meta])
  const status = useEngineStatus()
  const events = useEvents()
  const [copied, setCopied] = useState(false)
  const { effective, loading: placeLoading, error: placeError } = useEffectiveFilters(meta, filters)
  // Las pestañas editan filtros efectivos; si el lugar está activo se conserva y no se congela en estaciones.
  const onEffective = (f: AnalysisFilters) =>
    onFilters(filters.place && f.stations === effective.stations ? { ...f, stations: filters.stations } : f)

  const share = async () => {
    try {
      await navigator.clipboard.writeText(window.location.href)
      setCopied(true)
      setTimeout(() => setCopied(false), 2000)
    } catch {
      window.prompt('Copia este enlace para compartir la consulta:', window.location.href)
    }
  }

  return (
    <div className="mx-auto flex w-full max-w-[1800px] flex-1 flex-col gap-4 px-3 py-4 sm:px-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div role="tablist" aria-label="Vistas del análisis" className="flex gap-1 overflow-x-auto border-b">
          {TABS.map((t) => (
            <button
              key={t.value}
              type="button"
              role="tab"
              id={`tab-${t.value}`}
              aria-selected={tab === t.value}
              aria-controls="analysis-panel"
              onClick={() => onTab(t.value)}
              className={cn(
                '-mb-px whitespace-nowrap border-b-2 px-3 py-2 text-sm font-medium focus-visible:outline-2 focus-visible:outline-ring',
                tab === t.value ? 'border-primary text-primary' : 'border-transparent text-muted-foreground hover:text-foreground',
              )}
            >
              {t.label}
            </button>
          ))}
        </div>
        <button
          type="button"
          onClick={share}
          className="flex h-8 items-center gap-1.5 rounded-md border border-input bg-card px-2.5 text-xs font-medium hover:bg-accent"
        >
          {copied ? <CheckIcon className="size-3.5" aria-hidden /> : <Link2 className="size-3.5" aria-hidden />}
          {copied ? 'Enlace copiado' : 'Compartir consulta'}
        </button>
      </div>

      <FilterBar meta={meta} summary={summary} filters={filters} effective={effective} onChange={onFilters} />

      <div id="analysis-panel" role="tabpanel" aria-labelledby={`tab-${tab}`} className="flex flex-col gap-4">
        {status.state === 'error' ? (
          <Notice tone="warn">No se pudo iniciar el motor de análisis: {status.error}. Intenta recargar la página.</Notice>
        ) : status.state !== 'ready' ? (
          <div className="flex flex-col gap-2 rounded-lg border bg-card p-6" role="status" aria-live="polite">
            <p className="text-sm font-medium">Preparando el análisis estadístico…</p>
            <p className="text-xs text-muted-foreground">
              Se cargan las mediciones de cada estación una sola vez y se indexan para los cálculos.
              {status.state === 'loading' && ` ${formatInt(status.loaded)} de ${formatInt(status.total)} estaciones.`}
            </p>
            {status.state === 'loading' && (
              <div className="h-1.5 overflow-hidden rounded-full bg-muted">
                <div className="h-full bg-primary transition-[width]" style={{ width: `${(status.loaded / Math.max(1, status.total)) * 100}%` }} />
              </div>
            )}
          </div>
        ) : tab === 'consulta' ? (
          <ConsultaTab
            meta={meta}
            filters={filters}
            effective={effective}
            placeLoading={placeLoading}
            placeError={placeError}
            onFilters={onFilters}
            events={events}
            onShowOnMap={onShowOnMap}
          />
        ) : tab === 'comparar' ? (
          <CompareTab meta={meta} filters={effective} compare={compare} onCompare={onCompare} events={events} />
        ) : (
          <AdvancedTab meta={meta} filters={effective} onShowOnMap={onShowOnMap} />
        )}
      </div>
    </div>
  )
}
