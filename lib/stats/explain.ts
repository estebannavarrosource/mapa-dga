import { formatPct, formatStat } from '../format.ts'
import type { Interpretation, InterpretParam } from './interpret.ts'
import { CMP_ABOVE, CMP_BELOW, relativeChange, type Obs } from './series.ts'

const lc = (s: string) => s.charAt(0).toLowerCase() + s.slice(1)

export type Variation = {
  /** `pct` solo en escalas de razón con base positiva; `abs` en el resto */
  kind: 'pct' | 'abs' | 'none'
  /** valor firmado (nuevo − anterior en abs, % en pct) */
  value: number | null
  direction: 'up' | 'down' | 'same' | null
  prev: Obs | null
  reason: string | null
}

/** Última medición numérica estrictamente anterior a `latest`. */
export function previousObs(obs: readonly Obs[], latest: Obs): Obs | null {
  for (let i = obs.length - 1; i >= 0; i--) {
    const o = obs[i]
    if (o.t < latest.t && o.v != null && Number.isFinite(o.v)) return o
  }
  return null
}

const censoredMsg = 'Alguno de los dos resultados fue informado bajo o sobre un límite analítico; no se calcula la variación.'

/** Variación respecto de la medición anterior; nunca produce NaN ni porcentajes inválidos. */
export function variation(latest: Obs, prev: Obs | null, kind: InterpretParam['kind']): Variation {
  const none = (reason: string): Variation => ({ kind: 'none', value: null, direction: null, prev, reason })
  if (latest.v == null) return none('La última medición no es numérica.')
  if (!prev || prev.v == null) return none('No hay una medición anterior con la cual comparar.')
  if (latest.c !== 0 || prev.c !== 0) return none(censoredMsg)
  const diff = latest.v - prev.v
  const direction = Math.abs(diff) < 1e-12 ? 'same' : diff > 0 ? 'up' : 'down'
  const pct = relativeChange(prev.v, latest.v, kind)
  return pct != null
    ? { kind: 'pct', value: pct, direction, prev, reason: null }
    : { kind: 'abs', value: diff, direction, prev, reason: null }
}

/** "↓ 51,6 %" o "↑ 0,3 unidades"; null cuando no es calculable. */
export function variationText(v: Variation, unit: string): string | null {
  if (v.kind === 'none' || v.value == null) return null
  if (v.direction === 'same') return 'Sin cambio'
  const arrow = v.direction === 'up' ? '↑' : '↓'
  const mag = Math.abs(v.value)
  return v.kind === 'pct' ? `${arrow} ${formatPct(mag, 1)}` : `${arrow} ${formatStat(mag)}${unit ? ` ${unit}` : ''}`
}

const CONCENTRATION_UNIT = /(mg|µg|ug|ng|g)\s*\/\s*l/i

/**
 * Explicación en lenguaje llano (máximo tres oraciones), construida solo con
 * plantillas y cifras ya calculadas. No evalúa cumplimiento de normas.
 */
export function explainResult(obs: readonly Obs[], param: InterpretParam, interp: Interpretation): string[] {
  const latest = interp.latest
  if (!latest) return ['No hay mediciones numéricas de este parámetro en el período seleccionado.']
  const name = lc(param.label)
  const unit = param.unit ? ` ${param.unit}` : ''
  const subject = CONCENTRATION_UNIT.test(param.unit) ? `La concentración de ${name}` : `El valor de ${name}`
  const out: string[] = []

  const prev = previousObs(obs, latest)
  const v = variation(latest, prev, param.kind)
  if (v.kind === 'none') {
    if (latest.c === CMP_BELOW || latest.c === CMP_ABOVE) {
      out.push(
        `El laboratorio informó el resultado ${latest.c === CMP_BELOW ? 'bajo' : 'sobre'} su límite analítico, por lo que no se conoce el valor exacto.`,
      )
    } else if (!prev) {
      out.push('Es la única medición numérica disponible de este parámetro en esta estación.')
    } else {
      out.push('La medición anterior se informó bajo o sobre un límite analítico, por lo que no se calcula la variación.')
    }
  } else if (v.direction === 'same') {
    out.push(`${subject} se mantuvo igual que en la medición anterior.`)
  } else {
    const verb = v.direction === 'up' ? 'aumentó' : 'disminuyó'
    const amount = v.kind === 'pct' ? formatPct(Math.abs(v.value as number), 1) : `${formatStat(Math.abs(v.value as number))}${unit}`
    out.push(`${subject} ${verb} ${amount} respecto de la medición anterior.`)
  }

  const ref = interp.ref
  const med = ref ? `${formatStat(ref.p50)}${unit}` : null
  const side =
    !ref || latest.v == null ? null : latest.v > ref.p50 ? 'por encima de' : latest.v < ref.p50 ? 'por debajo de' : 'igual a'
  switch (interp.status) {
    case 'central':
      out.push(
        side === 'igual a'
          ? `Coincide con su mediana histórica (${med}) y está dentro del intervalo central de los valores registrados en esta estación.`
          : `Se encuentra ${side} su mediana histórica (${med}), pero dentro del intervalo central de los valores registrados en esta estación.`,
      )
      break
    case 'typical':
      out.push(`Se encuentra ${side} su mediana histórica (${med}), dentro del rango habitual de esta estación.`)
      break
    case 'above':
      out.push(`Está sobre el comportamiento habitual de esta estación: es mayor que el 95 % de sus mediciones anteriores.`)
      break
    case 'below':
      out.push(`Está bajo el comportamiento habitual de esta estación: es menor que el 95 % de sus mediciones anteriores.`)
      break
    case 'new-max':
      out.push('Es el valor más alto registrado en esta estación hasta ahora.')
      break
    case 'new-min':
      out.push('Es el valor más bajo registrado en esta estación hasta ahora.')
      break
    case 'insufficient':
      out.push(
        `Hay pocas mediciones anteriores (${ref?.n ?? 0}) para describir con confianza qué es habitual en esta estación.`,
      )
      break
    default:
      break
  }
  return out.slice(0, 3)
}
