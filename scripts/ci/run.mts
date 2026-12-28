import { execFileSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { dirname, isAbsolute, join } from 'node:path'
import { inspect, ts } from '../api-docs/inspect.mts'
import { validateInputs } from './inputs.mts'
import { checkWire } from './wire.mts'
import { checkCrate } from './crates.mts'
import { plan } from './plan.mts'
import { timed } from './timing.mts'
import { baseTree, compare, snapshot } from './revisions.mts'

const fetchWire = process.env.AIUR_PREPARE_WIRE === '1'
const wireHome = process.env.AIUR_WIRE_HOME
delete process.env.AIUR_PREPARE_WIRE
delete process.env.AIUR_WIRE_HOME

const args = process.argv.slice(2)
const list = args[0] === '--list'
if (list) args.shift()
const audit = args.length === 1 && args[0] === '--all'
if (!audit && (args.length !== 2 || args[0] !== '--base')) {
  throw Error('Use node scripts/ci/run.mts [--list] --base FULL_SHA or --all')
}

function select() {
  const tree = snapshot('HEAD')
  validateInputs(tree)
  const before = audit ? undefined : baseTree(args[1])
  const changed = before && compare(before, tree)
  return { base: args[1], changed, ...plan(before, tree, changed) }
}

function types(files: string[]) {
  const compiler = process.env.AIUR_TYPESCRIPT
  if (!compiler || !isAbsolute(compiler)) throw Error('Set AIUR_TYPESCRIPT to the locked compiler')
  const program = ts.createProgram(files, {
    strict: true, noEmit: true, erasableSyntaxOnly: true, allowImportingTsExtensions: true,
    module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ESNext, moduleResolution: ts.ModuleResolutionKind.Bundler,
    paths: { typescript: [join(dirname(compiler), 'typescript.d.ts')] },
    types: ['node'], typeRoots: [join(dirname(compiler), '../../@types')],
  })
  const diagnostics = ts.getPreEmitDiagnostics(program)
  if (diagnostics.length) throw Error(ts.formatDiagnostics(diagnostics.slice(0, 30), {
    getCanonicalFileName: file => file, getCurrentDirectory: () => process.cwd(), getNewLine: () => '\n',
  }))
}

async function execute(selection: ReturnType<typeof select>) {
  const node = (...args: string[]) => execFileSync(process.execPath, args, { stdio: 'inherit' })
  const { api, apiIndex, bash, checks, full, models, packages, tests } = selection
  if (selection.unpacked.length) {
    if (audit) throw Error('Delivery audit found unpackaged source')
    console.warn('Awaiting packaging', selection.unpacked)
  }
  if (selection.wire) await timed('wire', () => checkWire(fetchWire, wireHome))
  if (selection.types.length) await timed('types', () => types(selection.types))
  if (bash.length) await timed('bash', () => {
    for (const path of bash) execFileSync('bash', ['-n', '--', path], { stdio: 'inherit' })
  })
  if (api.length || apiIndex) await timed('api', () => {
    const errors = api.flatMap(file => inspect(file, readFileSync(file, 'utf8')).errors)
    if (errors.length) throw Error(errors.join('\n'))
    if (apiIndex) node('scripts/api-docs.mts', '--check')
  })
  await timed('repository', () => node('scripts/test-components.mts', '--checks', ...checks))
  if (models.length) await timed('models', () => node('checks/verify-models.mjs', ...models))
  if (selection.crates.length) await timed('crates', () => {
    for (const manifest of selection.crates) checkCrate(manifest)
  })
  if (packages.length) await timed('packages', () => node('scripts/packages/check.mts', ...(full ? ['--all'] : packages)))
  if (tests.length) await timed('components', () =>
    node('scripts/test-components.mts', '--require-managers', ...(full ? [] : ['--selected', ...tests])))
}

if (list) console.log(JSON.stringify(select()))
else await timed('verification', async () => {
  const selection = await timed('selection', select)
  console.log(JSON.stringify(selection))
  await execute(selection)
})
