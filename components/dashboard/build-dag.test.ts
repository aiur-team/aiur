import assert from 'node:assert/strict'
import test from 'node:test'
import { arrange, pathOf } from './src/build-dag.ts'

const row = (id: string, wave: number | undefined, deps: string[] = [], lane = 'Work') => ({ id, wave, deps, lane })
const wide = (count: number, wave = 1) => Array.from({ length: count }, (_, i) => row(String(i + 1), wave))

test('every ticket stays in its own wave without touching another ticket or leaving the width', () => {
  // The size of the V1 plan at the desktop and phone widths. 78 + 129 + 20 + 28 + 18 + 8 + 2 + 1 + 1 = 285.
  const counts = [78, 129, 20, 28, 18, 8, 2, 1, 1]
  const plan = counts.flatMap((count, w) => Array.from({ length: count }, (_, i) =>
    row(`${w + 1}-${i}`, w + 1, w ? [`${w}-${i % counts[w - 1]}`] : [])))
  for (const [width, height] of [[1120, 570], [290, 440]]) {
    const map = arrange(plan, width, height)
    assert.equal(map.level, 0)
    assert(map.height <= height, `${map.height} is taller than ${height}`)
    assert.deepEqual(map.waves.map(band => [band.wave, band.count]), counts.map((count, i) => [i + 1, count]))
    for (const level of [0, 1, 2]) {
      const { places, waves, w, h } = arrange(plan, width, height, level)
      assert.equal(places.length, 285)
      for (const [i, a] of places.entries()) {
        const band = waves[a.row.wave! - 1]
        assert(a.y - h / 2 >= band.top - .01 && a.y + h / 2 <= band.top + band.height + .01, 'Outside its wave')
        assert(a.x - w / 2 >= -.01 && a.x + w / 2 <= width + .01, 'Outside the view')
        for (const b of places.slice(i + 1)) {
          assert(Math.abs(a.x - b.x) >= w - .01 || Math.abs(a.y - b.y) >= h - .01, `${a.row.id} touches ${b.row.id} at level ${level}`)
        }
      }
    }
  }
})

test('the first level is the most detail that fits, and a chosen level stays', () => {
  assert.equal(arrange(wide(9), 1100, 500).level, 2)
  assert.equal(arrange(wide(150), 1100, 500).level, 1)
  assert.equal(arrange(wide(900), 1100, 500).level, 0)
  assert.equal(arrange(wide(9), 1100, 500, 0).level, 0)
  assert.equal(arrange(wide(900), 1100, 500, 2).level, 2)
})

test('a sparse wave follows its prerequisites and the input order never moves a ticket', () => {
  const plan = [...wide(20), row('left', 2, ['1', '2']), row('right', 2, ['19', '20'])]
  const at = (rows: typeof plan) => new Map(arrange(rows, 1000, 300, 0).places.map(({ row, x, y }) => [row.id, [x, y]]))
  const first = at(plan)
  assert(first.get('left')![0] < 250 && first.get('right')![0] > 750)
  assert.deepEqual(at(plan.toReversed()), first)
})

test('an unknown wave has its own band at the end instead of a guess', () => {
  const { waves } = arrange([row('a', undefined), row('b', 3), row('c', 1)], 600, 300)
  assert.deepEqual(waves.map(band => band.wave), [1, 3, undefined])
})

test('the path follows visible links both ways, survives a cycle and never adds a hidden ticket to the map', () => {
  const plan = [row('a', 1), row('b', 2, ['a']), row('c', 3, ['b']), row('d', 2, ['a']), row('x', 4, ['y']), row('y', 4, ['x'])]
  assert.deepEqual([...pathOf(plan, 'b')].sort(), ['a', 'b', 'c'])
  assert.deepEqual([...pathOf(plan, 'a')].sort(), ['a', 'b', 'c', 'd'])
  assert.deepEqual([...pathOf(plan, 'x')].sort(), ['x', 'y'])
  const { places } = arrange([row('c', 3, ['hidden'])], 600, 300)
  assert.deepEqual(places.map(place => place.row.id), ['c'])
})

test('a crowded band stays inside the width and still shifts each line sideways', () => {
  for (const wave of [undefined, 1]) for (const [width, height] of [[290, 500], [1120, 570], [61, 400]]) {
    const rows = Array.from({ length: 285 }, (_, i) => row(String(i + 1), wave))
    const { places, w, h, waves } = arrange(rows, width, height, 0)
    assert.equal(waves.length, 1)
    assert.equal(places.length, 285)
    assert(Math.min(...places.map(place => place.x)) - w / 2 >= -.01)
    assert(Math.max(...places.map(place => place.x)) + w / 2 <= width + .01, `${width} px`)
    const lines = [...Map.groupBy(places, place => Math.round(place.y)).values()].map(line => line.map(place => place.x).sort((a, b) => a - b))
    for (const line of lines) for (const [i, x] of line.entries()) assert(!i || x - line[i - 1] >= w - .01, 'Two tickets touch')
    // A link from the line above would otherwise run through every mark below it.
    if (width > 100) assert(lines.at(-1)![0] - lines[0][0] >= w / 2 - .01, 'The lines form a plain grid')
    assert(h >= 12)
  }
})
