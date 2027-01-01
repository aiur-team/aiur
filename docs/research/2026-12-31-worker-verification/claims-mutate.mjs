import { cpSync, readFileSync, writeFileSync } from 'node:fs'
const [caller, out] = process.argv.slice(2)
const all = {
  rollback: ['lease-store', /\s*\|\|\s*now < last/],
  anyGeneration: ['commit', /\s*lease\.generation !== generation \|\|/],
  sameGeneration: ['transfer', /BigInt\(current\.generation\) \+ 1n/, 'BigInt(current.generation)'],
  lateRenewal: ['transfer', /\s*now >= current\.expiresAtMs \|\|/],
  lastInstant: ['commit', /tx\.nowMs >= lease\.expiresAtMs/, 'tx.nowMs > lease.expiresAtMs'],
  shorterRenewal: ['transfer', /Math\.max\(current\.expiresAtMs, now \+ ttlMs\)/, 'now + ttlMs'],
}
for (const [name, [file, find, put = '']] of Object.entries(all)) {
  cpSync(caller, `${out}/${name}`, { recursive: true })
  const path = `${out}/${name}/node_modules/@aiur/work-claims/dist/${file}.js`, text = readFileSync(path, 'utf8')
  if (text.split(find).length !== 2) throw new Error(name + ' must match once')
  writeFileSync(path, text.replace(find, put))
}
