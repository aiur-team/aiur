import { createHash } from 'node:crypto'
import { observe, type Store } from '../../group-telemetry/src/observe.ts'
import { measure, type Fact } from './measure.ts'

const fields = ['passed', 'failed', 'skipped', 'cancelled', 'todo'] as const
type Counts = Record<typeof fields[number], number>
type Start = {
  format: number, runner: string, goal?: string | null, revision: string | null, run: string, files: number, clean: boolean, startedMs: number, workload: string,
  runtime: { parallelism: number, cache: 'cold' | 'warm' | 'unknown', node: string, arch: string, platform: string, concurrency: number, timeout: number }
}
type Result = Counts & { path: string, tests: number, observedMs: number, durationMs: number }
type End = Counts & { files: number, durationMs: number | null, run: string, clean: boolean,
  success: boolean, endedMs: number, missing: string[] }
type Source = { run: string, attempt: string, tested: string, head: string, base: string }

const count = (n: number) => Number.isSafeInteger(n) && n >= 0
const duration = (n: number | null) => n !== null && Number.isFinite(n) && n >= 0 && n <= Number.MAX_SAFE_INTEGER
const sha = (s: string) => createHash('sha256').update(s).digest('hex')
const valid = (row: Counts) => fields.every(key => count(row[key]))
const total = (row: Counts) => fields.reduce((n, key) => n + row[key], 0)

function parseChecks(log: string) {
  if (Buffer.byteLength(log) > 4 * 1024 * 1024) throw Error('Expected one component test step up to 4 MiB')
  const selected = new Map<string, { seq: number, fingerprint: string }>()
  const records = new Map<string, Result>()
  const store: Store = new Map()
  let start: Start | undefined, end: End | undefined, job: Source | undefined
  for (const line of log.split(/\r?\n/)) {
    const text = line.replace(/^(?:[^\t]+\tRun isolated component tests\t)?\d{4}-\d\d-\d\dT[\d:.]+Z /, '')
    const host = text.match(/^base=([a-f0-9]{40}) head=([a-f0-9]{40}) tested=([a-f0-9]{40}) run=(\d+) attempt=(\d+)$/)
    if (host) {
      if (job || start) throw Error('Expected one run')
      const [, base, head, tested, run, attempt] = host
      job = { base, head, tested, run, attempt }
      continue
    }
    const row = text.match(/^(selected|baseline|result|components) (.+)$/)
    if (!row) continue
    const [, kind, payload] = row
    if (end) throw Error('Expected one run')
    if (kind === 'selected') {
      const entry = JSON.parse(payload)
      if (!Array.isArray(entry) || entry.length !== 2 || typeof entry[1] !== 'string' || !/^[a-f0-9]{64}$/.test(entry[1]))
        throw Error('Missing file identity')
      const [path, fingerprint] = entry
      if (start || selected.size >= 4096 || selected.has(path) || typeof path !== 'string' || path.length > 512 ||
          !/^components\/(?:[\w.-]+\/)*[\w.-]+\.(?:test|spec)\.m?ts$/.test(path) || path.split('/').includes('..') ||
          (/\.spec\.m?ts$/.test(path) && !/^components\/.+\/test\//.test(path)))
        throw Error('Invalid check selection')
      selected.set(path, { seq: selected.size, fingerprint })
    } else if (kind === 'baseline') {
      if (start) throw Error('Expected one run')
      const header: Start = JSON.parse(payload)
      const { format, revision, files, run, workload, startedMs, runtime } = header
      if (header.goal != null && (typeof header.goal !== 'string' || !/^[a-f0-9]{64}$/.test(header.goal)))
        throw Error('Invalid goal binding')
      if (format !== 1 || typeof header.runner !== 'string' || !/^[a-f0-9]{64}$/.test(header.runner) ||
          !count(runtime.parallelism) || !runtime.parallelism || !['unknown', 'cold', 'warm'].includes(runtime.cache) ||
          !count(startedMs) || !files || files !== selected.size || typeof workload !== 'string' ||
          typeof run !== 'string' || !/^[a-f0-9-]{36}$/.test(run) || !/^[a-f0-9]{64}$/.test(workload) ||
          (revision !== null && (typeof revision !== 'string' || !/^[a-f0-9]{40}(?:[a-f0-9]{24})?$/.test(revision))) ||
          ![runtime.arch, runtime.platform, runtime.node].every(s => typeof s === 'string' && /^[\w.-]{1,64}$/.test(s)) ||
          !count(runtime.timeout) || !runtime.timeout || !count(runtime.concurrency) || !runtime.concurrency) throw Error('Invalid baseline')
      const calculated = createHash('sha256').update(header.runner)
      for (const [path, entry] of selected) calculated.update(JSON.stringify([path, entry.fingerprint]))
      if (calculated.digest('hex') !== workload) throw Error('Inconsistent workload fingerprint')
      if (job && job.tested !== revision) throw Error('Different tested revision')
      start = header
    } else if (!start) throw Error('Missing baseline')
    else if (kind === 'components') {
      const summary: End = JSON.parse(payload)
      if (summary.run !== start.run || !count(summary.endedMs) || summary.endedMs < start.startedMs ||
          !valid(summary) || !Array.isArray(summary.missing) ||
          (summary.durationMs !== null && !duration(summary.durationMs))) throw Error('Invalid summary')
      end = summary
    } else {
      const item: Result = JSON.parse(payload)
      const seq = selected.get(item.path)?.seq
      if (seq === undefined || !valid(item) || !count(item.observedMs) || item.observedMs < start.startedMs || !count(item.tests) || !duration(item.durationMs))
        throw Error('Invalid check result')
      const status = observe({ scope: { project: 'aiur', run: job?.run ?? start.run, attempt: job?.attempt ?? start.run },
        source: 'test-components', epoch: start.workload, seq, revision: 0, kind: 'check',
        bytes: Buffer.from(payload), dataRef: item.path }, store)
      if (status === 'duplicate') continue
      if (status !== 'inserted') throw Error('Telemetry ' + status)
      records.set(item.path, item)
    }
  }
  if (!start) throw Error('Missing baseline')
  return { job, start, selected, records, end }
}

/**
 * Read one trusted component test log into file timings, suite wall time and evidence gaps.
 * Missing checks remain visible. Test names, failure text and arbitrary output provide no evidence.
 * Malformed records and conflicting results are rejected.
 */
export function readChecks(log: string) {
  return summarizeChecks(parseChecks(log))
}

function summarizeChecks({ job, start, selected, records, end }: ReturnType<typeof parseChecks>) {
  const { runtime, revision, workload, run: capture, startedMs } = start
  const run = job?.run ?? capture, attempt = job?.attempt ?? capture
  const { node, arch, platform, timeout, concurrency, parallelism, cache } = runtime
  const environment = { node, arch, platform, timeout, concurrency, parallelism, cache }
  const totals = { passed: 0, failed: 0, skipped: 0, cancelled: 0, todo: 0 }
  const items = Array.from(selected, ([path, { seq, fingerprint }]) => {
    const item = records.get(path)
    if (item) for (const key of fields) totals[key] += item[key]
    const result = !item || item.tests === 0 || item.tests !== total(item) ? 'unknown'
      : item.failed ? 'fail' : item.cancelled || item.todo ? 'unknown' : item.skipped ? 'skipped' : 'pass'
    return { path, fingerprint, source: [run, attempt, seq].join('/'), result,
      tests: item?.tests ?? null, durationMs: item?.durationMs ?? null, observedMs: item?.observedMs ?? startedMs }
  })
  const elapsed = end?.durationMs ?? null
  const endedMs = end?.endedMs ?? null
  const evidenceDigest = sha(JSON.stringify([job, start, Array.from(selected.keys(), p => records.get(p) ?? p), end]))
  const scope = ['factory', 'aiur', 'component-tests'] as const
  const files = { id: 'component-checks/file', version: 1, unit: 'ms' } as const
  const suite = { id: 'component-checks/wall', version: 1, unit: 'ms' } as const
  const facts: Fact[] = items.map(({ source, path, observedMs, durationMs }) => ({
    scope, kind: 'sample', ...files, source, subject: path, occurredMs: observedMs, observedMs, value: durationMs,
  }))
  const latest = Math.max(startedMs, ...items.map(i => i.observedMs))
  if (endedMs !== null && latest > endedMs) throw Error('Result after summary')
  facts.push({ scope, kind: 'sample', ...suite, source: capture, subject: capture,
    occurredMs: endedMs ?? startedMs, observedMs: endedMs ?? latest, value: elapsed })
  // The operator supplied this local log. Bind the read to that one
  // export. Multi-user applications must authenticate before any file read.
  const report = measure({ scope, fromMs: startedMs, untilMs: (endedMs ?? latest) + 1, definitions: [files, suite],
    evidenceDigest, facts }, requested => requested === scope)
  if (typeof report === 'string') throw Error(report)
  const gaps = [...report.gaps]
  if (!revision || start.clean !== true || (end && end.clean !== true)) gaps.push('Unpinned revision or working changes')
  if (!end) gaps.push('No completion record')
  else if (end.success !== true || end.files !== start.files || end.missing.length ||
    !fields.every(key => end[key] === totals[key])) gaps.push('Failed or inconsistent summary')
  if (items.some(row => row.result !== 'pass')) gaps.push('Incomplete or failing checks')
  if (!elapsed) gaps.push('No positive elapsed time')
  if (job && attempt !== '1') gaps.push('Hosted rerun. Retain previous attempts')
  if (end && elapsed && (Math.abs(end.endedMs - startedMs - elapsed) > Math.max(100, elapsed * 0.05) ||
      items.some(item => (item.durationMs ?? 0) > elapsed + 1))) gaps.push('Inconsistent durations')
  return { run, attempt, revision, capture, workload, environment, startedMs, endedMs, evidenceDigest,
    base: job?.base ?? null, head: job?.head ?? null, runner: start.runner, goal: start.goal ?? null,
    cohortDigest: report.cohortDigest, eligible: !gaps.length, totals, items, gaps,
    files: report.rows[0], wall: report.rows[1], durationMs: report.rows[1].value }
}
