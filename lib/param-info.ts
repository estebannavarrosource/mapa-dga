import { normalize } from './format'

const RULES: [RegExp, string][] = [
  [/^potencial de hidrogeno|^ph$/, 'Indica qué tan ácida o alcalina es el agua, en una escala de 0 a 14. El valor 7 es neutro.'],
  [/^conductividad/, 'Mide la capacidad del agua para conducir electricidad. Aumenta cuando hay más sales disueltas.'],
  [/^temperatura/, 'Temperatura del agua o de la muestra en el momento de la medición.'],
  [/^saturacion de oxigeno/, 'Porcentaje de oxígeno disuelto respecto del máximo que el agua podría contener en esas condiciones.'],
  [/^oxigeno disuelto/, 'Cantidad de oxígeno disponible en el agua. Es necesario para la vida acuática.'],
  [/^turbiedad/, 'Indica qué tan turbia o poco transparente está el agua por las partículas que lleva en suspensión.'],
  [/^solidos disueltos/, 'Cantidad total de sales y minerales disueltos en el agua.'],
  [/^solidos suspendidos/, 'Partículas que flotan o viajan suspendidas en el agua y que se pueden retener con un filtro.'],
  [/^solidos sedimentables/, 'Partículas que se depositan en el fondo cuando el agua se deja en reposo.'],
  [/^demanda bio/, 'Oxígeno que consumen los microorganismos al descomponer materia orgánica. Ayuda a estimar la carga orgánica del agua.'],
  [/^demanda quimica/, 'Oxígeno necesario para oxidar químicamente la materia presente en el agua.'],
  [/^clorofila/, 'Pigmento de las algas microscópicas. Se usa para estimar la cantidad de algas en el agua.'],
  [/^coliformes/, 'Bacterias presentes en el intestino de animales de sangre caliente. Se usan como indicador de contaminación de origen fecal.'],
  [/^nitrato|^nitrito|^nitrogeno|^amonio|^amoniaco/, 'Forma de nitrógeno disuelto en el agua. Puede provenir de procesos naturales y de actividades humanas.'],
  [/^fosfato|^fosforo/, 'Forma de fósforo disuelto en el agua. Puede provenir de procesos naturales y de actividades humanas.'],
  [/^dureza/, 'Se relaciona con la cantidad de calcio y magnesio disueltos en el agua.'],
  [/^alcalinidad/, 'Capacidad del agua para neutralizar ácidos. Depende sobre todo de los bicarbonatos y carbonatos disueltos.'],
  [/^razon de adsorcion/, 'Relación entre sodio, calcio y magnesio. Se usa para evaluar el agua destinada a riego.'],
  [/^potencial redox/, 'Indica la tendencia del agua a ganar o perder electrones; refleja sus condiciones químicas.'],
  [/^(cloruro|sulfato|bicarbonato|carbonato|fluoruro|silice|calcio|magnesio|sodio|potasio)/, 'Sustancia disuelta en el agua. Proviene en gran parte del contacto con rocas y suelos, y también puede tener origen humano.'],
  [/^(olor|color|transparencia)/, 'Característica que se evalúa con los sentidos (olor, color, transparencia) al momento del análisis.'],
  [/^aceites y grasas/, 'Cantidad de aceites y grasas presentes en la muestra de agua.'],
  [/total$/, 'Concentración total del elemento en la muestra: incluye lo que está disuelto y lo que viaja en partículas. Puede estar presente de forma natural en rocas y suelos.'],
  [/disuelt[oa]$/, 'Concentración del elemento que está disuelto en el agua, sin las partículas. Puede estar presente de forma natural en rocas y suelos.'],
]

export function paramDescription(name: string): string | null {
  const n = normalize(name)
  return RULES.find(([re]) => re.test(n))?.[1] ?? null
}
