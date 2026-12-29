// The site builds offline. Only an explicit maintainer refresh talks to GitHub.
import { readFileSync, writeFileSync } from 'node:fs'
import assert from 'node:assert/strict'
import { capture, prepare, productMap, root } from '../src/build-order/model.ts'
import { dashboardSnapshot } from '../dashboard/snapshot.ts'
import { normalized, refresh } from '../src/build-order/sync.ts'

const read = (file: string | URL) => JSON.parse(readFileSync(file, 'utf8'))
const input = (name: string) => read(new URL('../../' + root + '/' + name, import.meta.url))
const snapshot = new URL('../public/build/snapshot.json', import.meta.url)
const pin = read(new URL('../v1-source.json', import.meta.url))
const graph = input('graph.json'), order = input('launch/order.json'), tracker = input('tracker.json')
const schedule = prepare(graph, order, pin.revision)
const products = productMap(schedule.tickets, input('../inventory.json'), input('integration/groups.json'))
const capstone = graph.capstone
assert(schedule.tickets.some(row=>row.id===capstone), 'Missing final report')
const plan = { ...schedule, products, capstone }
const prev = read(snapshot)
const [mode, file, ...rest] = process.argv.slice(2)
assert(!rest.length && (mode === '--from' ? file : !file && [undefined, '--plan', '--refresh'].includes(mode)),
  'Use --plan, --refresh or --from <observations.json>. Omit arguments to check the saved build.')
if (!mode) assert.deepEqual(prev.plan, plan, 'Build order drift. Update the saved plan from reviewed V1 inputs.')

let saved = prev.saved
if (mode === '--from') {
  const data = read(file)
  saved = capture(plan, data.issues, data.pulls, data.checked)
} else if (mode === '--refresh') {
  saved = await refresh(plan, saved)
}
// Reproject only the permitted fields. Reject raw issue text, identities and
// partial snapshots even when someone edits the generated file directly.
function verify() {
  const { prs } = saved
  assert.deepEqual(saved,normalized(plan,saved))
  const {data,edges,groups}=dashboardSnapshot(plan,saved)
  assert.equal(edges,tracker.verified_edges)
  assert.equal(data.length,Object.keys(tracker.issues).length)
  for (const t of data) assert.equal(t.n,tracker.issues[t.id])
  console.log(data.length+' issues, '+edges+' dependencies, '+groups.length+' milestones, '+prs.length+' PR links')
}

verify()
if (mode) writeFileSync(snapshot,JSON.stringify({plan,saved})+'\n')
