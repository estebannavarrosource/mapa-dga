import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import {
  assignStations,
  countByUnit,
  indexAreas,
  normalizeText,
  pointInGeometry,
  searchUnits,
  visibleUnits,
  type BasinCollection,
  type LimitCollection,
} from '../lib/basins.ts'

const load = <T,>(f: string) => JSON.parse(readFileSync(new URL(`../public/geo/rm/${f}`, import.meta.url), 'utf8')) as T

const square: GeoJSON.Polygon = { type: 'Polygon', coordinates: [[[0, 0], [10, 0], [10, 10], [0, 10], [0, 0]]] }
const donut: GeoJSON.Polygon = {
  type: 'Polygon',
  coordinates: [square.coordinates[0], [[4, 4], [6, 4], [6, 6], [4, 6], [4, 4]]],
}
const multi: GeoJSON.MultiPolygon = { type: 'MultiPolygon', coordinates: [square.coordinates, [[[20, 20], [30, 20], [30, 30], [20, 30], [20, 20]]]] }

test('punto en polígono: Polygon, huecos y MultiPolygon', () => {
  assert.equal(pointInGeometry([5, 5], square), true)
  assert.equal(pointInGeometry([15, 5], square), false)
  assert.equal(pointInGeometry([5, 5], donut), false)
  assert.equal(pointInGeometry([2, 2], donut), true)
  assert.equal(pointInGeometry([25, 25], multi), true)
  assert.equal(pointInGeometry([15, 15], multi), false)
})

test('selección inicial 3/8/43 y ampliada 5/15/61', () => {
  const expected: [string, number, number][] = [
    ['cuencas.geojson', 3, 5],
    ['subcuencas.geojson', 8, 15],
    ['subsubcuencas.geojson', 43, 61],
  ]
  for (const [file, rm, all] of expected) {
    const fc = load<BasinCollection>(file)
    const level = fc.features[0].properties.nivel
    const base = { level, cuenca: null, subcuenca: null }
    assert.equal(visibleUnits(fc.features, { ...base, includeBorder: false }).length, rm, file)
    assert.equal(visibleUnits(fc.features, { ...base, includeBorder: true }).length, all, file)
    for (const f of fc.features) assert.equal(typeof f.properties.codigo_bna, 'string')
  }
})

test('filtros dependientes por cod_cuenca y cod_subcuenca', () => {
  const fc = load<BasinCollection>('subsubcuencas.geojson')
  const maipo = visibleUnits(fc.features, { level: 'subsubcuenca', includeBorder: true, cuenca: '057', subcuenca: null })
  assert.ok(maipo.length > 0 && maipo.every((f) => f.properties.cod_cuenca === '057'))
  const sub = maipo[0].properties.cod_subcuenca!
  const only = visibleUnits(fc.features, { level: 'subsubcuenca', includeBorder: true, cuenca: '057', subcuenca: sub })
  assert.ok(only.length > 0 && only.every((f) => f.properties.cod_subcuenca === sub))
})

test('búsqueda sin distinguir tildes y por código', () => {
  const fc = load<BasinCollection>('cuencas.geojson')
  assert.equal(normalizeText('Río Maipo'), 'rio maipo')
  assert.ok(searchUnits(fc.features, 'rio maipo').some((f) => f.properties.codigo_bna === '057'))
  assert.ok(searchUnits(fc.features, '057').some((f) => f.properties.nombre === 'Río Maipo'))
})

test('asignación: fuera de RM, sin coincidencia, única y en límite sin duplicar', () => {
  const limit = indexAreas([{ type: 'Feature', properties: {}, geometry: square }])
  const units = indexAreas([
    { type: 'Feature', properties: { codigo_bna: 'A' } as never, geometry: { type: 'Polygon', coordinates: [[[0, 0], [6, 0], [6, 10], [0, 10], [0, 0]]] } },
    { type: 'Feature', properties: { codigo_bna: 'B' } as never, geometry: { type: 'Polygon', coordinates: [[[4, 0], [8, 0], [8, 10], [4, 10], [4, 0]]] } },
  ])
  const m = assignStations(
    [
      { id: 'fuera', x: 20, y: 20 },
      { id: 'hueco', x: 9, y: 5 },
      { id: 'a', x: 1, y: 5 },
      { id: 'ab', x: 5, y: 5 },
    ],
    limit,
    units,
  )
  assert.deepEqual(m.get('fuera'), { status: 'fuera-rm' })
  assert.deepEqual(m.get('hueco'), { status: 'sin-coincidencia' })
  assert.deepEqual(m.get('a'), { status: 'unica', code: 'A' })
  assert.deepEqual(m.get('ab'), { status: 'limite', codes: ['A', 'B'] })
  const c = countByUnit(m)
  assert.equal(c.inRegion, 3)
  assert.equal(c.noMatch + c.onBorder + Object.values(c.unique).reduce((a, b) => a + b, 0), c.inRegion)
})

test('límite regional real contiene Santiago centro', () => {
  const limit = indexAreas(load<LimitCollection>('limite-rm.geojson').features)
  assert.ok(limit.some((l) => pointInGeometry([-70.65, -33.45], l.geometry, l.box)))
  assert.ok(!limit.some((l) => pointInGeometry([-71.62, -33.04], l.geometry, l.box)))
})
