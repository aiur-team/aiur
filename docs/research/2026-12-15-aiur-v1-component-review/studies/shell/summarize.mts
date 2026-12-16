import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'

const file = process.argv[2] || new URL('timings.json', import.meta.url)
const { order, blocks }: {order: string[], blocks: number[][]} = JSON.parse(readFileSync(file, 'utf8'))
assert.deepEqual(order, ['direct', 'sh', 'bash', 'rust', 'node'])
assert.equal(blocks.length, 120)
assert(blocks.every(b => b.length === order.length && b.every(n => Number.isSafeInteger(n) && n > 0)))

function quantile(samples: number[], p: number) {
  const ordered = samples.toSorted((a, b) => a - b)
  const rank = p * (ordered.length - 1)
  const left = Math.floor(rank)
  const value = ordered[left] + (rank - left) * (ordered[left + 1] - ordered[left])
  return (value / 1e6).toFixed(2)
}

console.log('| Launcher | Median ms | p95 ms | Paired median vs direct ms |')
console.log('| --- | ---: | ---: | ---: |')
for (const [i, name] of order.entries()) {
  const samples = blocks.map(row => row[i])
  const delta = blocks.map(row => row[i] - row[0])
  console.log('|', name, '|', quantile(samples, 0.5), '|', quantile(samples, 0.95), '|', quantile(delta, 0.5), '|')
}
const difference = blocks.map(row => row[2] - row[3])
console.log('Bash minus Rust, paired median ms', quantile(difference, 0.5))
console.log('Rust faster in', difference.filter(n => n > 0).length, 'of', difference.length, 'blocks')
