// Prepare the authorized reads once. Raw tracker pages stay in this local process.
import assert from 'node:assert/strict'
import { snapshot } from './owner.mts'
import { panelOwners, panelData } from './panel-data.mts'

type Input = Awaited<ReturnType<typeof import('../../../build-activity-board/fixtures/planning.ts').fixture>>
const story: Record<string,readonly [string,string]> = {
  1: ['Polish the cockpit', 'Make flight information readable on phones and larger displays.'],
  2: ['Document flight controls', 'Add the navigation and targeting controls to the pilot guide.'],
  3: ['Tune shield warnings', 'Distinguish low shields from hull damage without relying on color.'],
  4: ['Add a practice flight', 'Introduce the controls in a short flight with no enemies.'],
  5: ['Refine the radar', 'Keep the target in view and leave room for the pilot’s thumbs. Compare both radar positions on a narrow screen.'],
  6: ['Load the flight deck', 'Open the cockpit with a usable first camera position.'],
  7: ['Support controllers', 'Keep keyboard shortcuts and add a controller layout.'],
  101: ['Test the flight deck', 'Check the cockpit at phone and desktop widths.'],
  102: ['Save the camera position', 'Restore the pilot’s preferred camera view.'],
  103: ['Draw the star field', 'Keep the target readable against bright stars.'],
  104: ['Map the flight controls', 'Connect steering and targeting inputs to the ship.'],
}

function configure(read:Input) {
  read.maxAgeMs = 30_000
  for (const row of read.activity.data.tickets) row.title = story[row.id][0]
  for (const [index,member] of read.current.members.entries()) read.tracker.data[index].values.title = story[member.id][0]
  for (const subject of read.order.data.view.tickets) subject.title = story[subject.id][0]
}

// The real planning owner resolves every visible filter combination. No second filter implementation in the browser.
function filters() {
  let scopes = [{}, {lane:'docs'}, {lane:'general'}]
  for (const flag of ['feature','queueHeld','paused','blocked','stalled']) {
    scopes = scopes.concat(scopes.map(scope=>({...scope,[flag]:flag==='feature'?'1':true})))
  }
  return scopes
}

/** @internal Derive both full operator snapshots from the same project and run. */
export async function operatorFrames(root:string) {
  const owners = panelOwners(root)
  const scopes = filters()
  const frames = []
  for (const second of [false,true]) {
    const input = await snapshot(owners.planning,second,4,0,{configure,scopes,run:owners.run})
    const panel = await panelData(owners,input)
    const { assigned, answers, fleet, evidence } = panel
    const worker = fleet.rows[0].children[0]
    const current = answers[0].result.sections.now[0]
    assert.deepEqual([current.id,current.identity.generation,worker.attempt], [assigned.ticket,assigned.generation,assigned.attempt])
    assert.equal(evidence.source.phase,'waiting')
    assert.equal(current.paused,true)
    assert.equal(evidence.source.progress.percent,second?68:42)
    const details = input.details.map(detail=>({...detail,description:story[detail.key.ticket][1]}))
    frames.push({...panel,plan:input.plan,details,worker:worker.role,progress:evidence.source.progress.percent})
  }
  return frames
}
