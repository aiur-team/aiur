// Planning evidence for the handoff branch. All inputs are observations, never permissions or a second queue.
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { reviewFacts, observedPaths } from './start.mjs'

// The builder reads these files on the lead branch in addition to sources.json.
// The V1 tree is already pinned by its commit. Include the renderer so a changed rule gets a new observation.
export const localFacts = read => Object.fromEntries([
  'work.txt','scopes.json','conflicts.json','replay.mjs','start.mjs','deliveries.mjs','capture.mjs',
  ...[1,2,3].map(i => '../rank/landings-'+i+'.csv')
].map(name => [name,read(name)]))

const stable = value => Array.isArray(value) ? value.map(stable)
  : value && typeof value === 'object' ? Object.fromEntries(Object.keys(value).sort().map(k => [k,stable(value[k])]))
  : value
const digest = value => createHash('sha256').update(JSON.stringify(stable(value))).digest('hex')
const numeric = (a,b) => a-b
const byId = ([a],[b]) => a-b
const once = ids => assert.equal(new Set(ids).size,ids.length,'duplicate observation')

function key(record, local) {
  const { revision, taken, observation, ...facts } = structuredClone(record)
  const { issues, closed, pulls, changes, pullFiles, reports } = facts
  once(issues.map(([n]) => n))
  once(pulls.map(([n]) => n))
  const active = new Set(issues.map(([n]) => n))
  assert(Object.keys(closed).every(n => active.has(+n)))
  for(const row of issues.sort(byId)) {
    const [id,,labels,needs] = row
    // GitHub includes every coordination comment in updated_at. The coordination thread has no
    // dispatchable scope. Work, receipts, claims and holds are recorded independently below.
    if (id===10447) row[6] = null
    once([...needs,...(closed[id] ?? [])])
    assert(needs.every(n => active.has(n)))
    assert((closed[id] ?? []).every(n => Number.isSafeInteger(n) && n>0 && !active.has(n)))
    labels.sort()
    needs.sort(numeric)
    closed[id]?.sort(numeric)
  }
  for(const ids of Object.values(reports)) ids.sort(numeric)
  pulls.sort(byId)
  const links = reviewFacts(facts)
  assert.deepEqual(Object.keys(changes).sort(),Object.keys(pullFiles).sort())
  for(const { number, files:paths } of links) {
    const { files } = changes[number]
    assert.deepEqual(observedPaths(changes[number]),paths.slice().sort())
    files.sort((a,b) => a.filename < b.filename ? -1 : a.filename > b.filename ? 1 : 0)
    pullFiles[number].paths.sort()
    pullFiles[number].tickets.sort(numeric)
  }
  return digest({facts,local})
}

/** Retain the saved revision and original time on a retry. Never use a fresh clock as evidence of changed work. */
export function planCapture(fresh,local,saved) {
  const observation = key(fresh,local)
  if (saved?.observation===observation) {
    assert.equal(key(saved,local),observation,'saved observation changed')
    return structuredClone(saved)
  }
  if (saved) assert.notEqual(fresh.revision,saved.revision,'changed facts need a new revision')
  assert(fresh.revision && fresh.taken)
  return { ...structuredClone(fresh),observation }
}

/** Feed the shipped planning example, retaining closed prerequisites and file statuses as well as current holds. */
export function planningInputs(record) {
  const {issues,closed,pulls,changes,pullFiles,observation} = record
  assert.match(observation,/^[0-9a-f]{64}$/)
  return {
    issues:{complete:true,rows:issues.map(row => {
      const [number,,,open] = row
      // The shared context covers links changed by title or description without a new PR head.
      return {number,revision:digest([number,observation]),needs:[
        ...open.map(number => ({number,open:true})),
        ...(closed[number] ?? []).map(number => ({number,open:false}))
      ]}
    })},
    pulls:{complete:true,rows:pulls.filter(([,ref]) => ref==='v1').map(([number,,head]) => {
      assert.equal(head,pullFiles[number].sha)
      return {number,head,...structuredClone(changes[number])}
    })}
  }
}

/** Compare every named output byte, including the saved observations. */
export function pageStamp(revision, files) {
  assert(revision && Object.keys(files).length && Object.values(files).every(s => typeof s==='string'))
  return {revision,digest:digest(files)}
}
