import { execFileSync } from 'node:child_process'
import { readFileSync, writeFileSync } from 'node:fs'
import { dirname, isAbsolute, join } from 'node:path'
import { inspect, ts } from '../api-docs/inspect.mts'
import { validateInputs } from './inputs.mts'
import { checkWire } from './wire.mts'
import { checkCrate } from './crates.mts'
import { covers, divide, isGroup, onDisk, receipt, share } from './groups.mts'
import { plan } from './plan.mts'
import { timed } from './timing.mts'
import { baseTree, compare, snapshot } from './revisions.mts'

const fetchWire = process.env.AIUR_PREPARE_WIRE === '1'
const wireHome = process.env.AIUR_WIRE_HOME
delete process.env.AIUR_PREPARE_WIRE
delete process.env.AIUR_WIRE_HOME
// A hosted job alone has these. No test may see them.
const jobs = process.env.AIUR_CI_JOBS, run = process.env.AIUR_CI_RUN, proof = process.env.AIUR_CI_RECEIPT
delete process.env.AIUR_CI_JOBS
delete process.env.AIUR_CI_RUN
delete process.env.AIUR_CI_RECEIPT

const args = process.argv.slice(2)
const list = args[0] === '--list'
if (list) args.shift()
const group = args[0] === '--group' ? args.splice(0, 2)[1] : undefined
const audit = args.length === 1 && args[0] === '--all'
if (!audit && (args.length !== 2 || args[0] !== '--base') || group !== undefined && !isGroup(group)) {
  throw Error('Use node scripts/ci/run.mts [--list] [--group JOB] --base FULL_SHA or --all')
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

type Stage = Parameters<typeof timed>[0]

/** Everything that this selection starts, in its order. */
function stages(selection: ReturnType<typeof select>) {
  const node = (...args: string[]) => execFileSync(process.execPath, args, { stdio: 'inherit' })
  const { api, apiIndex, bash, checks, full, models, packages, tests } = selection, work: [Stage, () => unknown][] = []
  const add = (needed: unknown, stage: Stage, task: () => unknown) => { if (needed) work.push([stage, task]) }
  add(selection.wire, 'wire', () => checkWire(fetchWire, wireHome))
  add(selection.types.length, 'types', () => types(selection.types))
  add(bash.length, 'bash', () => {
    for (const path of bash) execFileSync('bash', ['-n', '--', path], { stdio: 'inherit' })
  })
  add(api.length || apiIndex, 'api', () => {
    const errors = api.flatMap(file => inspect(file, readFileSync(file, 'utf8')).errors)
    if (errors.length) throw Error(errors.join('\n'))
    if (apiIndex) node('scripts/api-docs.mts', '--check')
  })
  // Without a group this always runs, and an empty list fails.
  add(checks.length || !group, 'repository', () => node('scripts/test-components.mts', '--checks', ...checks))
  add(models.length, 'models', () => node('checks/verify-models.mjs', ...models))
  add(selection.crates.length, 'crates', () => {
    for (const manifest of selection.crates) checkCrate(manifest)
  })
  add(packages.length, 'packages', () => node('scripts/packages/check.mts', ...(full ? ['--all'] : packages)))
  // Only a run without groups gives complete timing evidence.
  add(tests.length, 'components', () =>
    node('scripts/test-components.mts', '--require-managers', ...(full && !group ? [] : ['--selected', ...tests])))
  return work
}

async function execute(selection: ReturnType<typeof select>) {
  if (selection.unpacked.length) {
    if (audit) throw Error('Delivery audit found unpackaged source')
    console.warn('Awaiting packaging', selection.unpacked)
  }
  for (const [stage, task] of stages(selection)) await timed(stage, task)
}

if (list) {
  // A focused run stays whole in the last job, and the jobs before it do nothing.
  const selection = select(), part = !group || !selection.full && group === 'verify' ? selection : divide(selection, selection.full ? group : 'select')
  console.log(JSON.stringify(group ? { ...part, stages: stages(part).map(([stage]) => stage) } : part))
} else await timed('verification', async () => {
  const selection = await timed('selection', select)
  console.log(JSON.stringify(selection))
  if (!group) return execute(selection)
  if (!proof || !run) throw Error('Set AIUR_CI_RUN and AIUR_CI_RECEIPT')
  if (selection.full) covers(selection, onDisk())
  const at = { commit: execFileSync('git', ['rev-parse', '--verify', 'HEAD'], { encoding: 'utf8' }).trim(), run }
  const part = share(at, group, selection, JSON.parse(jobs || '{}'))
  if (part) await execute(part)
  writeFileSync(proof, 'receipt=' + receipt(at, group, selection) + '\nfull=' + !!selection.full + '\n')
})
