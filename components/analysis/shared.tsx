'use client'

import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react'
import { Download, ImageDown, Info, Maximize2, Minimize2, TriangleAlert } from 'lucide-react'
import { downloadSvgPng } from '@/lib/analysis/export'
import { cn } from '@/lib/utils'

export const DISCLAIMER =
  'Las diferencias respecto del comportamiento histórico no implican necesariamente contaminación, incumplimiento normativo o riesgo para la salud.'

export function Panel({
  title,
  description,
  actions,
  children,
  className,
  id,
}: {
  title?: ReactNode
  description?: ReactNode
  actions?: ReactNode
  children: ReactNode
  className?: string
  id?: string
}) {
  return (
    <section id={id} className={cn('rounded-lg border bg-card p-4', className)} aria-label={typeof title === 'string' ? title : undefined}>
      {(title || actions) && (
        <div className="mb-3 flex flex-wrap items-start justify-between gap-2">
          <div className="min-w-0">
            {title && <h3 className="text-sm font-semibold text-foreground">{title}</h3>}
            {description && <p className="mt-0.5 text-xs leading-relaxed text-muted-foreground text-pretty">{description}</p>}
          </div>
          {actions && <div className="flex flex-wrap items-center gap-1.5">{actions}</div>}
        </div>
      )}
      {children}
    </section>
  )
}

export function SmallButton({
  children,
  onClick,
  active,
  disabled,
  title,
  className,
  type = 'button',
  ...rest
}: {
  children: ReactNode
  onClick?: () => void
  active?: boolean
  disabled?: boolean
  title?: string
  className?: string
  type?: 'button' | 'submit'
  'aria-label'?: string
  'aria-pressed'?: boolean
  'aria-expanded'?: boolean
}) {
  return (
    <button
      type={type}
      onClick={onClick}
      disabled={disabled}
      title={title}
      className={cn(
        'inline-flex h-8 items-center gap-1.5 rounded-md border px-2.5 text-xs font-medium whitespace-nowrap transition-colors focus-visible:outline-2 focus-visible:outline-ring disabled:pointer-events-none disabled:opacity-50',
        active ? 'border-primary bg-primary text-primary-foreground' : 'border-input bg-card text-foreground hover:bg-accent',
        className,
      )}
      {...rest}
    >
      {children}
    </button>
  )
}

/** Grupo de botones de selección única (accesible como radiogroup). */
export function Segmented<T extends string>({
  value,
  options,
  onChange,
  label,
}: {
  value: T
  options: { value: T; label: string; disabled?: boolean }[]
  onChange: (v: T) => void
  label: string
}) {
  return (
    <div role="radiogroup" aria-label={label} className="inline-flex flex-wrap rounded-md border border-input bg-card p-0.5">
      {options.map((o) => (
        <button
          key={o.value}
          type="button"
          role="radio"
          aria-checked={value === o.value}
          disabled={o.disabled}
          onClick={() => onChange(o.value)}
          className={cn(
            'h-7 rounded px-2.5 text-xs font-medium whitespace-nowrap focus-visible:outline-2 focus-visible:outline-ring disabled:opacity-40',
            value === o.value ? 'bg-primary text-primary-foreground' : 'text-foreground hover:bg-accent',
          )}
        >
          {o.label}
        </button>
      ))}
    </div>
  )
}

export function Check({ checked, onChange, children }: { checked: boolean; onChange: (v: boolean) => void; children: ReactNode }) {
  return (
    <label className="inline-flex cursor-pointer items-center gap-1.5 text-xs text-foreground">
      <input type="checkbox" className="size-3.5 accent-[var(--primary)]" checked={checked} onChange={(e) => onChange(e.target.checked)} />
      {children}
    </label>
  )
}

export function Notice({ tone = 'info', children }: { tone?: 'info' | 'warn'; children: ReactNode }) {
  const Icon = tone === 'warn' ? TriangleAlert : Info
  return (
    <div
      className={cn(
        'flex gap-2 rounded-md border px-3 py-2 text-xs leading-relaxed',
        tone === 'warn' ? 'border-destructive/30 bg-destructive/5 text-foreground' : 'border-primary/20 bg-accent text-foreground',
      )}
    >
      <Icon className={cn('mt-0.5 size-3.5 shrink-0', tone === 'warn' ? 'text-destructive' : 'text-primary')} aria-hidden />
      <div className="min-w-0">{children}</div>
    </div>
  )
}

export function Disclaimer() {
  return (
    <p className="flex gap-2 text-xs leading-relaxed text-muted-foreground">
      <Info className="mt-0.5 size-3.5 shrink-0" aria-hidden />
      {DISCLAIMER}
    </p>
  )
}

export function Empty({ title, children }: { title: string; children?: ReactNode }) {
  return (
    <div className="flex flex-col items-center justify-center gap-1 rounded-md border border-dashed px-4 py-10 text-center">
      <p className="text-sm font-medium text-foreground">{title}</p>
      {children && <div className="max-w-md text-xs leading-relaxed text-muted-foreground">{children}</div>}
    </div>
  )
}

export function Loading({ label = 'Calculando…', className }: { label?: string; className?: string }) {
  return (
    <div role="status" className={cn('flex items-center justify-center gap-2 py-10 text-xs text-muted-foreground', className)}>
      <span className="size-3.5 animate-spin rounded-full border-2 border-primary border-t-transparent motion-reduce:animate-none" aria-hidden />
      {label}
    </div>
  )
}

export function ExportButton({ onClick, label = 'CSV' }: { onClick: () => void; label?: string }) {
  return (
    <SmallButton onClick={onClick} title={`Descargar ${label}`}>
      <Download className="size-3.5" aria-hidden />
      {label}
    </SmallButton>
  )
}

/**
 * Contenedor de gráfico con pantalla completa y descarga PNG. El SVG se
 * obtiene del primer <svg data-chart> dentro del contenedor.
 */
export function ChartFrame({
  title,
  filename,
  children,
  actions,
  className,
}: {
  title: string
  filename: string
  children: (fullscreen: boolean) => ReactNode
  actions?: ReactNode
  className?: string
}) {
  const ref = useRef<HTMLDivElement>(null)
  const [full, setFull] = useState(false)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    const on = () => setFull(document.fullscreenElement === ref.current)
    document.addEventListener('fullscreenchange', on)
    return () => document.removeEventListener('fullscreenchange', on)
  }, [])

  const toggleFull = useCallback(() => {
    const el = ref.current
    if (!el) return
    if (document.fullscreenElement) void document.exitFullscreen()
    else if (el.requestFullscreen) void el.requestFullscreen().catch(() => setFull((f) => !f))
    else setFull((f) => !f)
  }, [])

  const png = useCallback(async () => {
    const svg = ref.current?.querySelector<SVGSVGElement>('svg[data-chart]')
    if (!svg) return
    try {
      setError(null)
      await downloadSvgPng(svg, filename, title)
    } catch (e) {
      setError(e instanceof Error ? e.message : 'No se pudo generar la imagen')
    }
  }, [filename, title])

  return (
    <div
      ref={ref}
      className={cn('flex flex-col bg-card', full && 'fixed inset-0 z-50 overflow-auto p-4 [&:fullscreen]:static', className)}
    >
      <div className="mb-2 flex flex-wrap items-center justify-end gap-1.5">
        {actions}
        <SmallButton onClick={png} aria-label="Descargar gráfico como imagen PNG" title="Descargar PNG">
          <ImageDown className="size-3.5" aria-hidden />
          PNG
        </SmallButton>
        <SmallButton onClick={toggleFull} aria-label={full ? 'Salir de pantalla completa' : 'Ver en pantalla completa'} title="Pantalla completa">
          {full ? <Minimize2 className="size-3.5" aria-hidden /> : <Maximize2 className="size-3.5" aria-hidden />}
        </SmallButton>
      </div>
      {error && <p className="mb-2 text-xs text-destructive">{error}</p>}
      <div className={cn('min-h-0', full && 'flex-1')}>{children(full)}</div>
    </div>
  )
}

/** Ancho observado de un elemento (para SVG responsivos). */
export function useWidth<T extends HTMLElement>() {
  const ref = useRef<T>(null)
  const [w, setW] = useState(0)
  useEffect(() => {
    const el = ref.current
    if (!el) return
    const ro = new ResizeObserver((e) => setW(Math.floor(e[0].contentRect.width)))
    ro.observe(el)
    setW(Math.floor(el.getBoundingClientRect().width))
    return () => ro.disconnect()
  }, [])
  return [ref, w] as const
}

export const SERIES_COLORS = ['var(--series-1)', 'var(--series-2)', 'var(--series-3)', 'var(--series-4)', 'var(--series-5)', 'var(--series-6)']
export const seriesColor = (i: number) => SERIES_COLORS[i % SERIES_COLORS.length]
/** Formas distintas por serie, para no depender solo del color */
export const SERIES_SHAPES = ['circle', 'square', 'triangle', 'diamond', 'cross', 'circle-open'] as const
