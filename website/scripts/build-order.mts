// The site builds offline. Only an explicit maintainer refresh talks to GitHub.
import { readFileSync, writeFileSync } from 'node:fs'
import assert from 'node:assert/strict'
import { capture, prepare, project, root } from '../public/build/model.js'
import { refresh } from '../public/build/sync.js'

const read = (file: string | URL) => JSON.parse(readFileSync(file, 'utf8'))
const input = (name: string) => read(new URL('../../' + root + '/' + name, import.meta.url))
const snapshot = new URL('../public/build/snapshot.json', import.meta.url)
const pin = read(new URL('../v1-source.json', import.meta.url))
const graph = input('graph.json'), order = input('launch/order.json'), tracker = input('tracker.json')
const plan = prepare(graph, order, pin.revision)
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
  const { issues, prs, checked } = saved
  const rebuilt = capture(plan, issues.map((x: typeof issues[number]) => ({
    number:x.n, updated_at:x.time, labels:[...x.tags, ...(x.percent===null?[]:['progress:'+x.percent+'%'])],
    state:x.closed?'closed':'open', state_reason:x.complete?'completed':null
  })), [], checked)
  const ids = new Set(plan.tickets.map((t: {n:number}) => t.n))
  const seen = new Set<string>()
  for (const {n,number,merged,draft} of prs) {
    const key = number + '/' + n
    assert(ids.has(n) && Number.isSafeInteger(number) && number > 0 && !seen.has(key))
    assert.equal(typeof merged,'boolean')
    assert.equal(typeof draft,'boolean')
    seen.add(key)
    rebuilt.prs.push({n,number,merged,draft})
  }
  assert.deepEqual(saved,rebuilt)
  const {data,edges,groups}=project(plan,saved)
  assert.equal(edges,tracker.verified_edges)
  assert.equal(data.length,Object.keys(tracker.issues).length)
  for (const t of data) assert.equal(t.n,tracker.issues[t.id])
  console.log(data.length+' issues, '+edges+' dependencies, '+groups.length+' milestones, '+prs.length+' PR links')
}

verify()
if (mode) writeFileSync(snapshot,JSON.stringify({plan,saved})+'\n')
