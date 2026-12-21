// Synthetic observer test only. No Aiur code, credentials, network, or real clock.
import assert from 'node:assert/strict'
import { isDeepStrictEqual } from 'node:util'

const instances = ['A/1', 'A/2', 'B/1']
const resources = ['Core', 'GraphQL'] as const
const actions = ['open', 'poll', 'page', 'detail', 'reconnect']
const end = 300
type Resource = typeof resources[number]
type Stage = 'scheduled' | 'admitted' | 'denied' | 'transport'
// A test harness can tell a scheduled refresh from a passive view using the same worker.
type Cause = 'schedule' | 'view' | 'owner' | null
type Observation = [second: number, instance: string, actor: string, pool: string,
  resource: Resource, operation: string, stage: Stage, unitsStatusOrDue: number | null, cause: Cause]
type Fault = 'none' | 'direct' | 'timer' | 'job' | '304' | 'denial' | 'reservation' |
  'shift actor' | 'shift cost' | 'shift time' | 'timeout' | 'missing control' | 'shift cause' | 'missing cause'

function fixture(viewers: number, fault: Fault = 'none') {
  const window: Observation[] = []
  const controls: Observation[] = []
  let rows = window
  let visits = 0
  function send(second: number, instance: string, actor: string, resource: Resource,
    operation: string, units: number, cause: Cause, status: number | null = 200) {
    const scope = [second, instance, actor, 'shared', resource, operation] as const
    rows.push([...scope, 'admitted', units, cause])
    rows.push([...scope, 'transport', status, cause])
  }

  for (const [minute, action] of actions.entries()) {
    const tick = 60 * minute
    for (let viewer = 0; viewer < viewers; viewer++) {
      visits++ // Held projection or unavailable. The only injected demand is on reconnect.
      if (viewer || action !== 'reconnect') continue
      if (fault === 'direct') send(tick, 'A/1', 'dashboard', 'Core', 'detail', 1, 'view')
      if (fault === 'job' || fault === 'timer') {
        rows.push([tick, 'B/1', 'sync', 'shared', 'GraphQL', 'sweep', 'scheduled', tick + 75, 'view'])
        if (fault === 'timer') send(tick + 75, 'B/1', 'sync', 'GraphQL', 'sweep', 2, 'view')
      }
      if (fault === 'timeout') send(tick, 'A/2', 'worker', 'Core', 'detail', 1, 'view', null)
      if (fault === '304') rows.push([tick, 'A/2', 'sync', 'shared', 'Core', 'etag', 'transport', 304, 'view'])
      if (fault === 'denial') rows.push([tick, 'B/1', 'sync', 'shared', 'Core', 'detail', 'denied', 0, 'view'])
      if (fault === 'reservation') rows.push([tick, 'A/1', 'sync', 'shared', 'Core', 'detail', 'admitted', 1, 'view'])
    }
    for (const id of instances) {
      const affected = viewers > 0 && action === 'reconnect' && id === 'B/1'
      const actor = affected && fault === 'shift actor' ? 'worker' : 'sync'
      const cause = affected && fault === 'shift cause' ? 'view'
        : affected && fault === 'missing cause' ? null : 'schedule'
      const delay = affected && fault === 'shift time' ? 1 : 0
      const shift = viewers > 0 && action === 'reconnect' && fault === 'shift cost'
        ? Number(id === 'A/1') - Number(id === 'B/1') : 0
      rows.push([tick, id, 'sync', 'shared', 'GraphQL', 'sweep', 'scheduled', tick + 20, cause])
      send(tick + 10, id, 'sync', 'Core', 'issues', 1, 'schedule')
      send(tick + 20 + delay, id, actor, 'GraphQL', 'sweep', 2 + shift, cause)
    }
  }
  // A separate owner read must reach each observed path after passive viewing.
  rows = controls
  for (const id of instances) for (const resource of resources) {
    send(end + 16, id, 'owner', resource, 'refresh', 1, 'owner')
    if (fault === 'missing control' && id === 'B/1' && resource === 'GraphQL') rows.pop()
  }
  return { window, controls, visits, viewers }
}

const signatures = (rows: Observation[]) => rows.map(row => JSON.stringify(row)).sort()
const expectedControls = instances.flatMap(id => resources.flatMap(resource =>
  (['admitted', 'transport'] as const).map(stage =>
    [end + 16, id, 'owner', 'shared', resource, 'refresh', stage, stage === 'admitted' ? 1 : 200, 'owner'] as Observation)))

function inspect(run: ReturnType<typeof fixture>) {
  const { window, controls } = run
  const valid = run.visits === run.viewers * actions.length &&
    window.every(row => row[8] === 'schedule' || (run.viewers > 0 && row[8] === 'view')) &&
    window.every(row => row[6] !== 'admitted' || row[7] !== null) &&
    isDeepStrictEqual(signatures(controls), signatures(expectedControls))
  const count = (stage: Stage) => window.filter(row => row[6] === stage).length
  const units = (api: Resource) => window.reduce((sum, row) =>
    sum + (row[4] === api && row[6] === 'admitted' ? Number(row[7]) : 0), 0)
  return { valid, trace: signatures(window), totals: {
    attempts: count('transport'), admissions: count('admitted'), denials: count('denied'), jobs: count('scheduled'),
    core: units('Core'), points: units('GraphQL')
  } }
}

function compare(base: ReturnType<typeof inspect>, trial: ReturnType<typeof inspect>) {
  if (!base.valid || !trial.valid) return 'unverified'
  return isDeepStrictEqual(base.trace, trial.trace) ? 'equal' : 'changed'
}

const base = inspect(fixture(0))
assert.deepEqual(base.totals, { attempts: 30, admissions: 30, denials: 0, jobs: 15, core: 15, points: 30 })
console.log('Synthetic five-minute windows, owner controls excluded')
console.log('viewers | case | attempts | admissions | denials | jobs | Core units | GraphQL points | verdict')
function check(n: number, fault: Fault, expected: ReturnType<typeof compare>) {
  const run = fixture(n, fault)
  if (fault === 'shift cause' || fault === 'missing cause') {
    // Every observation available to the previous meter is identical, down to timing.
    const prior = (rows: Observation[]) => rows.map(row => row.slice(0, 8))
    assert.deepEqual(prior(run.window), prior(fixture(0).window))
  }
  const trial = inspect(run)
  const verdict = compare(base, trial)
  assert.equal(verdict, expected, fault)
  if (fault.startsWith('shift') || fault === 'missing control') assert.deepEqual(trial.totals, base.totals)
  console.log([n, fault, ...Object.values(trial.totals), verdict].join(' | '))
}
for (const n of [0, 1, 3, 50]) {
  check(n, 'none', 'equal')
  if (n === 0) continue
  for (const fault of ['direct', 'timer', 'job', '304', 'denial', 'reservation', 'timeout',
    'shift actor', 'shift cost', 'shift time', 'shift cause'] as const) check(n, fault, 'changed')
  check(n, 'missing control', 'unverified')
  check(n, 'missing cause', 'unverified')
}
assert.equal(compare(inspect(fixture(0, 'missing control')), inspect(fixture(1))), 'unverified')

// A viewer label on a no-viewer baseline signals broken attribution.
for (const cause of [null, 'view'] as const) {
  const contaminated = fixture(0)
  contaminated.window[0][8] = cause
  assert.equal(compare(inspect(contaminated), inspect(fixture(1))), 'unverified')
}

// Equality cannot detect an expensive idle schedule. These are fixture limits only.
const ceiling = { attempts: 30, admissions: 30, jobs: 15, core: 15, points: 30 }
function accepted(a: ReturnType<typeof inspect>, b: ReturnType<typeof inspect>) {
  if (compare(a,b) !== 'equal') return false
  return [a,b].every(row => Object.entries(ceiling).every(([key,limit]) =>
    row.totals[key as keyof typeof ceiling] <= limit))
}
assert(accepted(base,inspect(fixture(50))))
assert(!accepted(base,inspect(fixture(1,'missing control'))))
assert(!accepted(base,inspect(fixture(3,'shift time'))))
for (const stage of ['scheduled','admitted','transport'] as const) {
  const sameExcess=(viewers:number)=>{
    const run=fixture(viewers)
    run.window.push([295,'B/1','sync','shared','Core','extra',stage,stage==='scheduled'?310:stage==='transport'?304:1,'schedule'])
    return inspect(run)
  }
  const a=sameExcess(0), b=sameExcess(50)
  assert.equal(compare(a,b),'equal')
  assert(!accepted(a,b),stage+' exceeded the idle allowance in both traces')
}
for (const resource of resources) {
  const higherCost=(viewers:number)=>{
    const run=fixture(viewers)
    const row=run.window.find(r=>r[4]===resource&&r[6]==='admitted')!
    row[7]=Number(row[7])+1
    return inspect(run)
  }
  const a=higherCost(0), b=higherCost(50)
  assert.equal(compare(a,b),'equal')
  assert(!accepted(a,b),resource+' exceeded its independent budget')
}
console.log('Equal traces with excess jobs, admissions, attempts, Core or GraphQL costs rejected.')
