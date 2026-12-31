// Extract only the trusted installed example's disposable host. Package code is never rewritten.
import assert from 'node:assert/strict'
import { readFileSync, writeFileSync } from 'node:fs'
const file = readFileSync('creator-pickup.handoff.test.mjs', 'utf8')
const a = file.indexOf('const project = ')
const b = file.indexOf('function open(state, afterResolve)')
const c = file.indexOf("test('one creator ticket", b)
assert(0 < a && a < b && b < c)
const settings = "export const project = 'game', actor = 'writer', grant = 'g1'\n"
const source = file.slice(0, a) + settings + file.slice(b, c) + 'export { open, confirm }\n'
writeFileSync('installed-host.mjs', source, { flag: 'wx' })
