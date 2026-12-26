// Local contributor tool for reviewed V1 checkouts. Routes come only from the catalog.
import { lstatSync, realpathSync } from 'node:fs'
import { join } from 'node:path'
import { checkModels } from './models.mts'

const dir = join(import.meta.dirname, '../../../docs/formal')
const readCatalog = () => import('../../../docs/formal/catalog.mts')
type Inspect = (id: string, model: Record<string, unknown>) => void | Promise<void>

/** Check one selection of catalog IDs, validating each contract during its only import. */
export async function checkSelection(ids: readonly string[], inspect?: Inspect) {
  const { catalog, files, flows, validate, validateFlow } = await readCatalog()
  const paths = new Map([...files].map(([id, file]) => [join(dir, file), id]))
  const selected = ids.map(id => {
    const path = files.get(id)
    if (!path) throw Error('Unknown model: ' + id)
    return join(dir, path)
  })
  return checkModels(selected, (file, model) => {
    const id = paths.get(file)
    if (!id) throw Error('Unexpected model: ' + file)
    const flow = flows.find(name => name === id)
    if (flow) validateFlow(flow, model)
    else {
      const row = catalog.find(entry => entry.id === id && !entry.held)
      if (!row) throw Error('Missing contract: ' + id)
      validate(row, model)
    }
    return inspect?.(id, model)
  })
}

type Contract = {
  scope: string
  exclusions: string[]
  tickets?: Record<string, string>
}

function describe(contract: Contract, packet?: string) {
  const lines = ['Scope · ' + contract.scope]
  if (packet && contract.tickets) lines.push(packet + ' · ' + contract.tickets[packet])
  lines.push('Exclusions · ' + contract.exclusions.join(' '))
  return lines.map(line => line.replace(/[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/gu, ' ')).join('\n')
}

function unverified(reason: string) {
  console.error('Unverified. ' + reason)
  return 2
}

function available(file: string) {
  return lstatSync(file, { throwIfNoEntry: false })?.isFile() && realpathSync(file) === file
}

async function main(args: string[]) {
  if (args.length !== 1) return unverified('Use --list or one model, issue or packet ID.')
  const routes = await readCatalog().catch(() => undefined)
  if (!routes) return unverified('The catalog is missing or invalid. Check the reviewed V1 checkout.')
  const { bindings, files, heldAliases, obligations } = routes
  if (args[0] === '--list') {
    const offered = [...files].filter(([, file]) => available(join(dir, file)))
    if (offered.length !== files.size) console.error('Partial checkout. Found ' + offered.length + ' of ' + files.size + ' reviewed models.')
    console.log(offered.map(([id]) => id).sort().join('\n'))
    return 0
  }
  const id = bindings.get(args[0])
  if (!id) {
    if (heldAliases.has(args[0])) return unverified('This component is on hold. No model was run.')
    return unverified('No model route. Use --list or the original implementation ticket or packet.')
  }
  const file = files.get(id)
  if (!file || !available(join(dir, file))) return unverified(id + ' has no reviewed source in this checkout.')
  let details = ''
  const { status, results, errors } = await checkSelection([id], (_, model) => {
    details = describe(model.contract as Contract, obligations.get(args[0]))
  })
  for (const error of errors) console.error(error)
  if (status === 2) return unverified('Incomplete check. Inspect the source and test summary.')
  if (status !== 0) return status
  const { sha256, passed } = results[0]
  console.log(id + ' · reference model · sha256 ' + sha256)
  console.log('Contract · docs/formal/' + files.get(id))
  console.log(details)
  console.log('From the trusted V1 root · Named checks · node --test --test-isolation=none docs/formal/' + file)
  console.log(passed + ' passed across the whole model · Implementation remains unchecked by this run.')
  return 0
}

if (import.meta.main === undefined) process.exitCode = unverified('Use Node 24.2 or newer')
if (import.meta.main) process.exitCode = await main(process.argv.slice(2))
