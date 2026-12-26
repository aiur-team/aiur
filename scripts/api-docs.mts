import { createHash } from 'node:crypto'
import { lstatSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { inspect, compilerVersion, type Entry } from './api-docs/inspect.mts'

const omitted = new Set(['test', 'tests', '__tests__', 'fixtures', 'examples', 'demos', 'tools', 'node_modules', 'dist', 'target'])
const scripts = /\.(?:[cm]?[tj]s|[tj]sx)$/
const privateFile = /^test[-_]|(?:^|[._-])(?:tests?|spec)\.[^.]+$|\.d\.[^.]+$/

function collect(root: string, directory: string, files: string[]) {
  for (const item of readdirSync(join(root, directory), { withFileTypes: true })) {
    if (omitted.has(item.name)) continue
    const file = directory + '/' + item.name
    if (item.isSymbolicLink()) throw Error('Refusing a linked API source at ' + file)
    if (item.isDirectory()) collect(root, file, files)
    if (item.isFile() && scripts.test(item.name) && !privateFile.test(item.name)) {
      if (!/^components\/[a-z][a-z0-9-]*\/(?:[\w.-]+\/)*[\w.-]+$/.test(file)) {
        throw Error('Unsupported component source path ' + file)
      }
      files.push(file)
    }
  }
}

export function sources(root: string) {
  if (!lstatSync(join(root, 'components')).isDirectory()) throw Error('Missing regular components directory')
  const files: string[] = []
  collect(root, 'components', files)
  if (!files.length) throw Error('No API sources discovered')
  return files.sort()
}

// Match Git's blob identity for unpublished edits without writing to the Git object store.
function blob(bytes: Buffer) {
  return createHash('sha1').update('blob ' + bytes.length + '\0').update(bytes).digest('hex')
}

/** Collect public declarations and fingerprint every scanned module under a trusted checkout. */
export function catalog(root: string) {
  const files: { path: string, entries: Entry[] }[] = []
  const errors: string[] = []
  const hash = createHash('sha256')
  const paths = sources(root)
  for (const path of paths) {
    const bytes = readFileSync(join(root, path))
    hash.update(path + '\0' + blob(bytes) + '\0')
    const result = inspect(path, bytes.toString('utf8'))
    if (result.entries.length) files.push({ path, entries: result.entries })
    errors.push(...result.errors)
  }
  return { files, errors, scanned: paths.length, input: hash.digest('hex') }
}

/** Emit the stable website index only when every selected source passed inspection. */
export function serialize(result: ReturnType<typeof catalog>) {
  if (result.errors.length) throw Error('Refusing to publish an incomplete API reference.')
  const rows = result.files.map(file => '  ' + JSON.stringify(file)).join(',\n')
  return '{"format":1,"compiler":"' + compilerVersion + '","input":"' + result.input + '","files":[\n' + rows + '\n]}\n'
}

function run(mode = '--check') {
  if (process.argv.length > 3 || !['--check', '--write', '--audit'].includes(mode)) {
    throw Error('Usage: node scripts/api-docs.mts [--check | --write | --audit]')
  }
  const result = catalog(process.cwd())
  const { files, errors, scanned } = result
  const count = files.reduce((n, file) => n + file.entries.length, 0)
  console.log('API reference · ' + count + ' public declarations · ' + scanned + ' files scanned · ' + errors.length + ' errors')
  if (errors.length) {
    console.error(errors.join('\n'))
    process.exitCode = 1
    return
  }
  if (mode === '--audit') {
    console.log('Excluded directories · ' + [...omitted].join(', ') + '. Also excludes test, spec and declaration files.')
    return
  }
  const path = 'docs/api.json', data = serialize(result)
  if (mode === '--write') writeFileSync(path, data)
  else if (!readFileSync(path).equals(Buffer.from(data))) throw Error('Stale API reference. Run node scripts/api-docs.mts --write.')
}

if (import.meta.main) run(process.argv[2])
