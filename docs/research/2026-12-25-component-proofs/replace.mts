// replace.mts SOURCE TARGET OLD NEW : copy SOURCE with OLD replaced. OLD must occur exactly once.
import { readFileSync, writeFileSync } from 'node:fs'

const [source, target, old, next] = process.argv.slice(2)
if (!old || next === undefined) throw new Error('usage: replace.mts SOURCE TARGET OLD NEW')
const parts = readFileSync(source, 'utf8').split(old)
if (parts.length !== 2) throw new Error(`${source}: expected one match, found ${parts.length - 1}: ${old}`)
writeFileSync(target, parts.join(next))
