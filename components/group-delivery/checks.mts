import { closeSync, fstatSync, openSync, readFileSync } from 'node:fs'
import { checkGoal, freezeGoal } from './src/timing.ts'
import { readChecks } from './src/checks.ts'

// Read trusted local exports only. Never emit paths, failure text, provider
// details, arbitrary JSON fields or fragments from parse errors.
const usage = `node components/group-delivery/checks.mts
  [--json] RUN.log [...]
  --goal PERCENT HOURS suite|TEST_PATH BEFORE_1.log BEFORE_2.log [...]
  --compare GOAL.json BEFORE_1.log BEFORE_2.log [...] -- AFTER_1.log AFTER_2.log [...]`
function contents(path: string) {
  const fd = openSync(path, 'r')
  try {
    const stat = fstatSync(fd)
    if (!stat.isFile() || stat.size > 4 * 1024 * 1024) throw Error('Expected one log file up to 4 MiB')
    return readFileSync(fd, 'utf8')
  } finally {
    closeSync(fd)
  }
}

const read = (path: string) => readChecks(contents(path))
const paths = process.argv.slice(2)
if (paths[0] === '--goal' || paths[0] === '--compare') {
  try {
    if (paths.length > 51) throw Error('Too many inputs')
    if (paths[0] === '--goal') {
      const [, percent, hours, subject, ...logs] = paths
      const createdMs = Date.now(), untilMs = createdMs + Number(hours) * 3_600_000
      process.stdout.write(freezeGoal(logs.map(read), { subject, percent: Number(percent), createdMs, untilMs }))
    } else {
      const split = paths.indexOf('--')
      if (split < 3) throw Error('Missing inputs')
      const result = checkGoal(contents(paths[1]), paths.slice(2, split).map(read), paths.slice(split + 1).map(read))
      console.log(JSON.stringify(result, null, 2))
      if (result.outcome !== 'met') process.exitCode = 1
    }
  } catch {
    console.error('Cannot evaluate this goal. Supply trusted, complete logs in time order with matching cache state.\n' + usage)
    process.exitCode = 2
  }
} else {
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
}
