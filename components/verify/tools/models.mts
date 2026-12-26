// Call once in a fresh Node 24 process on reviewed local models.
import { createHash } from 'node:crypto'
import { lstatSync, readFileSync, readdirSync, realpathSync } from 'node:fs'
import { registerHooks } from 'node:module'
import { dirname, join, relative, sep } from 'node:path'
import { run } from 'node:test'
import { pathToFileURL } from 'node:url'

type Inspect = (file: string, module: Record<string, unknown>) => void | Promise<void>
type Result = { file: string, sha256: string, passed: number, failed: number }
const digest = (value: string | Buffer) => createHash('sha256').update(value).digest('hex')

function snapshot(file: string) {
  if (!file.endsWith('.mts')) throw Error('Expected a model: ' + file)
  const dir = file.slice(0, -4)
  const stat = lstatSync(dir, { throwIfNoEntry: false })
  const sources = [file]
  if (stat) {
    if (!stat.isDirectory() || realpathSync(dir) !== dir) throw Error('Invalid helpers: ' + dir)
    const names = readdirSync(dir).sort()
    if (!names.length) throw Error('Empty helpers: ' + dir)
    for (const name of names) sources.push(join(dir, name))
  }
  const entries = sources.map(path => {
    if (!path.endsWith('.mts') || !lstatSync(path).isFile() || realpathSync(path) !== path) {
      throw Error('Invalid model source: ' + path)
    }
    return [relative(dirname(file), path).split(sep).join('/'), digest(readFileSync(path))]
  })
  // Standalone roots retain the digest of their bytes. A split root binds names and bytes.
  return { sources, sha256: sources.length === 1 ? entries[0][1] : digest(JSON.stringify(entries)) }
}

// A second selected model must not supply an unbound helper to the first.
function guardImports(sources: Map<string, Result>) {
  const owners = new Map([...sources].map(([file, row]) => [pathToFileURL(file).href, row]))
  const unloaded = new Map([...sources.keys()].map(file => [pathToFileURL(file).href, file]))
  const hooks = registerHooks({
    resolve(specifier, context, next) {
      const result = next(specifier, context)
      const owner = context.parentURL && owners.get(context.parentURL)
      if (owner && !result.url.startsWith('node:') && owners.get(result.url) !== owner)
        throw Error('Import outside model: ' + specifier)
      return result
    },
    load(url, context, next) {
      const module = next(url, context)
      unloaded.delete(url)
      return module
    },
  })
  return { hooks, unloaded }
}

async function collect(files: readonly string[], sources: Map<string, Result>, inspect?: Inspect) {
  const errors: string[] = [], failures: string[] = []
  // Node creates a synthetic pass for empty files when passed directly to run().
  // Import during setup to count only actual checks, without discovering ambient files.
  const stream = run({ files: [], isolation: 'none', setup: async () => {
    for (const file of files) {
      try {
        const model = await import(pathToFileURL(file).href)
        await inspect?.(file, model)
      } catch (error) {
        errors.push(file + ': ' + String(error))
      }
    }
  } })
  const unobserved = new Set([...sources.keys()].filter(path => path.endsWith('.test.mts')))
  let passed = 0, summaries = 0
  for await (const { type, data } of stream) {
    if (type === 'test:summary') {
      summaries++
      const c = data.counts
      if (c.cancelled || c.skipped || c.todo || (!failures.length &&
        (!data.success || c.tests !== passed || c.passed !== passed))) errors.push('Incomplete model run')
    } else if (type === 'test:pass' || type === 'test:fail') {
      const { file } = data
      const row = file && sources.get(file)
      if (!file || !row || data.skip !== undefined || data.todo !== undefined) {
        errors.push('Unverified check: ' + data.file + ' ' + data.name)
      } else if (type === 'test:fail') {
        unobserved.delete(file)
        row.failed++
        failures.push(row.file + ' ' + data.name + ': ' + data.details.error?.message)
      } else if (data.details.type !== 'suite') {
        unobserved.delete(file)
        row.passed++
        passed++
      }
    }
  }
  for (const path of unobserved) errors.push('No checks in ' + path)
  if (summaries !== 1) errors.push('Missing or repeated summary')
  return { errors, failures }
}

/** Check each trusted model once. Status 1 means a failed check, 2 means unverified. */
export async function checkModels(files: readonly string[], inspect?: Inspect) {
  const results: Result[] = []
  try {
    // On some Node 24 releases a process filter overrides the options to run().
    const flags = [...process.execArgv, process.env.NODE_OPTIONS ?? ''].join(' ').replaceAll('"', '').replaceAll('_', '-')
    if (/--test-(name-pattern|skip-pattern|only|shard|rerun-failures)/.test(flags)) throw Error('Test filter active')
    if (!files.length) throw Error('Empty selection')
    const sources = new Map<string, Result>()
    for (const file of files) {
      const snap = snapshot(file)
      const row = { file, sha256: snap.sha256, passed: 0, failed: 0 }
      results.push(row)
      for (const path of snap.sources) {
        if (sources.has(path)) throw Error('Overlapping model sources: ' + path)
        sources.set(path, row)
      }
    }
    const { hooks, unloaded } = guardImports(sources)
    const { errors, failures } = await collect(files, sources, inspect).finally(() => hooks.deregister())
    for (const file of unloaded.values()) errors.push('Not loaded: ' + file)
    for (const row of results) {
      if (!row.passed && !row.failed) errors.push('No checks in ' + row.file)
      if (snapshot(row.file).sha256 !== row.sha256) errors.push('Model changed: ' + row.file)
    }
    return { status: errors.length ? 2 : failures.length ? 1 : 0, results, errors: [...errors, ...failures] }
  } catch (error) {
    return { status: 2, results, errors: [String(error)] }
  }
}
