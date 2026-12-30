'use client'

import { Info } from 'lucide-react'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogTrigger } from '@/components/ui/dialog'
import { referenceDay } from '@/lib/data'
import { formatDay, formatInt } from '@/lib/format'
import type { Meta } from '@/lib/types'

export function AboutDialog({ meta }: { meta: Meta | undefined }) {
  const withoutLocation = meta ? meta.totals.stations - meta.totals.located : 0
  return (
    <Dialog>
      <DialogTrigger
        className="flex h-9 items-center gap-1.5 rounded-lg px-2.5 text-sm font-medium text-header-foreground/90 hover:bg-white/10 focus-visible:outline-2 focus-visible:outline-white"
      >
        <Info className="size-4" aria-hidden />
        <span className="hidden sm:inline">Cómo leer los datos</span>
        <span className="sr-only sm:hidden">Cómo leer los datos</span>
      </DialogTrigger>
      <DialogContent className="max-h-[85dvh] overflow-y-auto sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>Cómo leer estos datos</DialogTitle>
          <DialogDescription>Para entender qué ves en el mapa y qué no.</DialogDescription>
        </DialogHeader>
        <div className="space-y-4 text-sm leading-relaxed text-foreground">
          <section>
            <h3 className="font-semibold">¿Qué es cada punto?</h3>
            <p className="text-muted-foreground">
              Cada punto es una estación donde se toman muestras de agua: un río, un pozo, una laguna u otra obra. Al
              seleccionarla ves sus mediciones a lo largo del tiempo.
            </p>
          </section>
          <section>
            <h3 className="font-semibold">¿El agua es buena o mala?</h3>
            <p className="text-muted-foreground">
              Este visor muestra los valores medidos tal como fueron reportados. El archivo de origen no incluye valores
              de referencia (normas o límites), por eso no se indica si un resultado es “bueno” o “malo”. Para
              interpretar un valor, consulta la norma que corresponda al uso del agua.
            </p>
          </section>
          <section>
            <h3 className="font-semibold">Signos “&lt;” y “&gt;”</h3>
            <p className="text-muted-foreground">
              Un resultado como “&lt; 0,02” significa que el laboratorio informó un valor menor a 0,02. En el gráfico se
              dibuja con un círculo vacío.
            </p>
          </section>
          <section>
            <h3 className="font-semibold">Qué hay detrás</h3>
            <ul className="list-disc space-y-1 pl-5 text-muted-foreground">
              {meta && (
                <>
                  <li>
                    {formatInt(meta.totals.rows)} mediciones de {formatInt(meta.totals.params)} parámetros en{' '}
                    {formatInt(meta.totals.stations)} estaciones, entre {formatDay(meta.range.min)} y{' '}
                    {formatDay(referenceDay(meta))}.
                  </li>
                  <li>
                    {formatInt(withoutLocation)} estaciones no tienen una ubicación válida en el reporte: no aparecen en
                    el mapa, pero sí se pueden buscar y ver sus datos.
                  </li>
                </>
              )}
              <li>Las estaciones cuyo nombre solo cambia en mayúsculas o tildes se agrupan como una misma estación.</li>
              <li>
                Si una estación fue reportada con más de una ubicación, se muestra la más frecuente y se avisa en su
                ficha.
              </li>
              <li>Las unidades y valores se muestran como vienen en el reporte original.</li>
              <li>Hay unas pocas mediciones con fecha posterior a hoy en el archivo original; se muestran tal como vienen.</li>
            </ul>
          </section>
        </div>
      </DialogContent>
    </Dialog>
  )
}
