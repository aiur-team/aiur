import { closeSync, fstatSync, openSync, readFileSync } from 'node:fs'
import { readChecks } from './src/checks.ts'

// Read trusted local exports only. Never emit paths, failure text, provider
// details, arbitrary JSON fields or fragments from parse errors.
const usage = 'node components/group-delivery/checks.mts [--json] RUN.log [...]'
function read(path: string) {
  const fd = openSync(path, 'r')
  try {
    const stat = fstatSync(fd)
    if (!stat.isFile() || stat.size > 4 * 1024 * 1024) throw Error('Expected one log file up to 4 MiB')
    return readChecks(readFileSync(fd, 'utf8'))
  } finally {
    closeSync(fd)
  }
}

const paths = process.argv.slice(2)
const json = paths[0] === '--json'
if (json) paths.shift()
if (!paths.length || paths.length > 50 || paths.some(p => p.startsWith('-'))) {
  console.error(usage)
  process.exitCode = 2
} else for (const [index, path] of paths.entries()) {
  try {
    const report = read(path)
    if (json) console.log(JSON.stringify(report))
    else {
      const { run, attempt, revision, files, totals, durationMs, gaps } = report
      const elapsed = durationMs === null ? 'unknown' : (durationMs / 1000).toFixed(3) + ' s'
      console.log([revision?.slice(0, 12) ?? 'no revision', run === attempt ? run : run + '/' + attempt,
        elapsed, files.observed + '/' + files.eligible + ' files timed',
        totals.passed + ' passed', totals.failed + ' failed', totals.skipped + ' skipped',
        totals.cancelled + ' cancelled', totals.todo + ' todo',
        ...gaps.slice(0, 3), ...(gaps.length > 3 ? ['+' + (gaps.length - 3) + ' gaps'] : [])].join(' · '))
    }
  } catch {
    console.error('Input ' + (index + 1) + ' unavailable or inconsistent. Supply one trusted test step up to 4 MiB.')
    process.exitCode = 1
  }
}
