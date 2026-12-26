// Local contributor tool for trusted V1 checkouts. No discovery from a PR or remote service.
import { createHash } from 'node:crypto'
import { existsSync, lstatSync, readFileSync, realpathSync } from 'node:fs'
import { join } from 'node:path'
import { run } from 'node:test'

const root = realpathSync(join(import.meta.dirname, '../../..'))
const dir = join(root, 'docs/formal')
const plan = join(root, 'docs/research/2026-12-15-aiur-v1-component-review/implementation')
const read = (file: string) => JSON.parse(readFileSync(join(plan, file), 'utf8'))
const tickets: { id: string, tracker: number, component: string }[] = read('graph.json').tickets
const groups: { name: string, choice: string, capability?: { ticket: number } }[] = read('integration/groups.json')
const bindings = new Map<string, string>()
for (const { id, tracker, component } of tickets) {
  if (component === 'BO-70' || component === 'BO-71') continue
  bindings.set(id, component)
  bindings.set(String(tracker), component)
}
for (const group of groups) {
  if (group.choice === 'composition' && group.capability) bindings.set(String(group.capability.ticket), group.name)
}
const login = read('additions/login-profiles/component.json')
for (const { id } of login.tickets) bindings.set(id, login.id)
const files = new Map<string, string>()
for (const name of new Set(bindings.values())) {
  if (!/^(BO-\d\d|[A-Z][a-zA-Z]+)$/.test(name)) continue
  const file = join(dir, name + '.mts')
  if (existsSync(file) && lstatSync(file).isFile() && realpathSync(file) === file) files.set(name, file)
}

const digest = (file: string) => createHash('sha256').update(readFileSync(file)).digest('hex')
async function main(args: string[]) {
  if (args.length !== 1) return 2
  if (args[0] === '--list') {
    console.log([...files.keys()].sort().join('\n'))
    return 0
  }
  const name = bindings.get(args[0]) ?? args[0]
  const file = files.get(name)
  if (!file) return 2
  const hash = digest(file)
  console.log(name + ' · reference model · sha256 ' + hash)
  let passed = 0, failures = 0, complete = false
  for await (const { type, data } of run({ files: [file], isolation: 'none' })) {
    if (type === 'test:pass' && data.file === file && !data.skip && !data.todo) passed++
    if (type === 'test:fail') {
      failures++
      console.error(data.name, data.details.error?.message)
    }
    if (type === 'test:summary') {
      const { tests, skipped, todo, cancelled } = data.counts
      complete = data.success && !skipped && !todo && !cancelled && passed > 0 && tests === passed
    }
  }
  if (failures) return 1
  if (!complete || digest(file) !== hash) return 2
  console.log(passed + ' passed · Implementation remains unchecked by this run.')
  return 0
}

const status = await main(process.argv.slice(2))
if (status === 2) console.error('Unverified. Use --list or give one available model name, packet or issue number.')
process.exitCode = status
