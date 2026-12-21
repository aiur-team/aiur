import assert from 'node:assert/strict'
import {readFileSync, writeFileSync} from 'node:fs'
import {join} from 'node:path'
import {byTicket, cases as evidenceCases} from './model.mts'
import {displayName} from '../tools/presentation.mjs'

// Pick a reviewed ticket for each independent use. The inventory owns capability
// membership. The review supplies the peer and its full regression check.
type Selection = [name: string, ticket: string, exercise: string]
const archive: Selection[] = [
  ['Build Order', '40-B', 'Plan A and B with a soft ordering hint. Keep both in wave one, even when admission for A is paused. Reject a hard cycle.'],
  ['Request Intake', '08-B', 'Extend the matched ticket after its owner changes twice. Refuse the stale proposal even if the original actor now holds it again.'],
  ['Build Queue', '29-C', 'Set order and hold H, lose the editor and recover both on another machine. Ignore a delayed release of an older revision.'],
  ['Research Spike', '55-A', 'Give the planner a screenshot alone. Stop at the time limit, record the missing functional check and leave the plan unchanged.'],
  ['Related Work Search', '08-A', 'Compare a reworded autosave request with an export touching the same path. Keep export separate and suggest the missing restore scope without writing.'],

  ['GitHub Access', '02-C', 'Race two tracker clients against one remaining Core request. Admit one, retain its debit after restart and account separately for GraphQL.'],
  ['GitHub Tracker', '07-B', 'Lose page two of an issue read. Date the previous snapshot, show incomplete coverage and forbid a second launch on unconfirmed intent.'],
  ['Linear Tracker', '07-C', 'Rename an issue and reuse its old key. Follow the immutable ID. A missing dependency page must still prevent an eligibility verdict.'],
  ['Repository Mirror', '17-A', 'Deliver a comment by webhook and polling. Publish one fact for that revision while keeping the same comment number in another repository distinct.'],
  ['Tracker Interface', '07-A', 'Read a paused issue with both a manual blocker and a native prerequisite. Clearing the manual blocker leaves the pause and prerequisite intact.'],

  ['Ticket Rules', '09-A', 'Explain Active with Paused, Blocked, an unmet prerequisite and an outstanding Request. Answering the Request alone must leave admission closed.'],
  ['Ticket Consolidation', '08-C', 'Interrupt consolidation after copying an incoming dependency. Keep the original open until outgoing links and required decisions also survive.'],
  ['Waits and Recovery', '19-B', 'Interrupt a step awaiting its result. Reconcile by attempt key. Unknown outcomes consume no retry, even after the original host disappears.'],

  ['Capacity Forecast', '23-C', 'Forecast two workers consuming five points each per hour from fifty remaining. Expect five hours and suppress the estimate when the burn sample disappears.'],
  ['Provider Selection', '24-A', 'Pin an account supporting medium effort under a high minimum. Require a hold on both initial selection and retry despite another available route.'],
  ['Work Claims', '03-A', 'Race two instances for one claim. Allow distinct authorized children under the winner and reject a third with overlapping writes.'],
  ['Scheduler', '30-B', 'Rank ten slots for equally weighted initiatives with nearly equal service. Expect five offers each regardless of host order and no capacity reservations during preview.'],
  ['Host Capacity', '28-B', 'Report thirty free process slots on the host and two inside the container. Use two, then withhold admission if the tighter limit becomes unreadable.'],
  ['Provider Health', '24-B', 'Time out one launch and lose the quota probe. Preserve uncertainty for that attempt without imposing a provider-wide outage on healthy callers.'],
  ['Scheduled Jobs', '18-C', 'Lose a scheduled cleanup reply. Suppress the next tick for that target until reconciled while independent cleanup remains eligible.'],
  ['Release Manager', '57-A', 'Present the published digest and a healthy controller without a successful read on the target. Withhold promotion.'],
  ['Work Overlap Check', '08-A', 'Compare separate outcomes sharing a file before work starts. Flag overlap for the claim owner without merging distinct requests or granting write access.'],
  ['Release Automation', '43-A', 'Change a helper shared by two skills. Plan both bundles, omit the unchanged CLI and reproduce the same version choices on repeat.'],

  ['Agent Runner', '01-A', 'Delegate a bounded direct task without a tracker. Repeat in coordinated mode with a revoked grant and require zero starts.'],
  ['Provider Adapters', '01-C', 'Resume a provider at cursor four. Emit duplicate event five once. Reject another provider’s same-named session as recovery evidence.'],
  ['Workspace Manager', '26-D', 'Interrupt setup before ownership confirmation. On another host without the seed, prepare a separate checkout at the pinned commit without deleting the first.'],
  ['Agent Sandbox', '13-D', 'Cancel a worker with a surviving helper under a declared cap. Verify whole-tree termination independently before claiming cleanup on that host.'],
  ['Ticket Worker', '09-D', 'Race two workers, pause before launch, then retry after release. Losing confirmation must lead to lookup of the same attempt before any replacement.'],
  ['Host Actions', '64-D', 'Drop a preview reply and restart the gateway. Recover the original job and output digest by key. Missing history permits no new capture.'],
  ['Workspace Prewarming', '27-C', 'Restore two workspaces from one seed. Editing the first must leave both the second and the seed byte-identical. Reject a substituted link.'],

  ['PR Evidence Check', '10-A', 'Supply matching bytes for the wrong PR or policy revision. Reject the scoped evidence and retain independently valid commit checks.'],
  ['Review Policy', '14-C', 'Require human review after a policy change on the same head. Reject withdrawn authority and keep unresolved change requests blocking landing.'],
  ['CI Diagnosis', '34-B', 'Provide truncated annotations and a separate lint failure. Retain both explanations, name missing evidence and request no rerun.'],
  ['Merge Queue', '11-C', 'Remove the queue entry and present a matching squash commit only on another branch. Confirm landing only after the target contains the reviewed change.'],
  ['Main Branch Health', '06-C', 'Follow a green tip with a timeout on its successor. Present the earlier result as historical and withhold admission based on it.'],

  ['Workflow Engine', '19-D', 'Gate a step on two Requests. Replay the first Command twice. Preserve completed siblings and do not advance through another outstanding Request or hold.'],
  ['Workflow Packs', '19-A', 'Install a newer pack after pinning a run. Preview the original definition again. Preserve the digest, reviewers and ready steps without launching work.'],

  ['Command Requests', '15-B', 'An agent opens a Request. Race a user and a delegated Executor answering it. Record one Command and reject the competing answer.'],
  ['Conversations', '51-C', 'Read a saved exchange after its live session ends. Keep the saved page and refuse to join another account’s similarly named session.'],
  ['Message Delivery', '50-D', 'Lose the reply after sending a message. Recover its receipt at the original destination or remain uncertain without a second wake. Delivery alone cannot prove task acceptance.'],
  ['Attention Inbox', '36-D', 'Remove the first host and its cache. Rebuild open Requests and incidents from authorized pages with one row per case. Mark gaps and avoid reads on repaint.'],
  ['Notification Rules', '66-A', 'Preview a subscribed device before and after permission removal. The second preview must skip the phone. Neither preview sends an alert.'],

  ['Delivery Analytics', '33-A', 'Measure a cohort with verified delivery, cancellation and closure without proof. Count one verified result and preserve both other dispositions.'],
  ['Experiment Manager', '05-A', 'Replay a frozen paired assignment with the same seed. Change one acceptance test and reject earlier rows against the new specification.'],
  ['Experiment Statistics', '61-B', 'Drop a timed-out unit from a required duration metric. Report incomplete coverage and decline inference even when both groups still contain observations.'],
  ['Token Usage', '22-B', 'Import two sessions each reporting local event one with seven and eleven tokens. Mirror one event. Require eighteen tokens in total.'],
  ['Quota Monitor', '23-A', 'Refresh only the short window after reset. Show the weekly reading as stale and overall remainder unknown despite a successful provider call.'],
  ['Cost Attribution', '22-C', 'Price a hundred input tokens including forty cached without a cached rate. Mark coverage incomplete. Repricing must preserve measured counts and observed cash.'],
  ['Spend Limits', '25-B', 'Reserve through an alias with short-window room and no weekly allowance. Refuse the request even if the caller omits the weekly limit.'],
  ['Run Efficiency', '33-B', 'Measure 52 quiet hours with overlapping pauses and blockers around hour 48. Expect one hung ticket and five no-progress hours.'],
  ['Telemetry Import', '31-B', 'Import an incomplete oversized record. Stop at the committed prefix, surface a gap and resume a replacement file from its own start.'],
  ['Capacity History', '33-C', 'Mirror two physical free slots across instances for thirty minutes. Count one eligible slot-hour. Unknown boot identity leaves a gap.'],
  ['Configuration Optimizer', '62-A', 'Offer two slow outliers from paired runs with unknown cache conditions. Withhold the settings change and give the reason.'],
  ['Event Journal', '16-C', 'Resume a subscription after journal replacement. Reject the old generation’s cursor and request a snapshot even if the new stream reuses sequence numbers.'],
  ['Incident Alerts', '35-C', 'Lose the recovery notification acknowledgement. Resolve the original receipt before sending again. With missing lookup evidence retain uncertainty and avoid a duplicate.'],
  ['Run and Host Telemetry', '31-C', 'Block a one-event sink and offer two samples. Report the drop without stalling the worker or advancing the flush position.'],
  ['Run Snapshots', '32-D', 'Recover only the shared start after host loss. Display confirmed start, unknown liveness and missing history without fetching private logs or restarting.'],

  ['Machine Directory', '38-A', 'Inspect a remote instance with reciprocal registration. Require its local dated response or gap with no recursive calls or delays to independent reads.'],
  ['Gateway Permissions', '38-B', 'Discover an authorized pause. Revoke the grant or replace the operation with an incompatible major before invocation. Reject the stale call without disabling other authorized operations.'],
  ['Fleet View', '39-A', 'Combine two authorized child attempts and a mirrored observation. Show one scoped ticket and both children once. Keep an equally numbered issue in another repository separate.'],
  ['Shared Priorities', '29-D', 'Reapply an offline priority move after a share edit. Require explicit rebase and preserve the outstanding reservation exactly once.'],
  ['Device Pairing', '68-D', 'Pair a phone to one of two instances serving a project. Remove its destination. Reconnection must not reveal or silently select the other instance.'],

  ['CLI', '45-D', 'Run the selected command directly and through the CLI in an offline install. Match output, effects and exit code. Reject an incompatible neighbor without affecting graph reads.'],
  ['Dashboard', '48-B', 'Open ten dashboards on a cold host after owner loss. Require zero viewer-triggered GitHub reads. Offline users retain authorized dated rows and the saved graph.'],
  ['Daily Digest', '33-D', 'Render the same digest repeatedly after a correction from nine to twelve units. Show twelve across authorized clients without rereading sources or leaking restricted totals.'],
  ['Agent Skills', '41-A', 'Select two skills with conflicting bytes at one shared helper path. Install nothing. Matching digests must share one file with both owners retained.'],
  ['Project Setup', '54-A', 'Select only prewarming in A while defaults point at B. Require explicit scope, no tracker installation and no changes in B.'],
  ['Session Launcher', '65-B', 'Replace a terminal session between inspection and attach. Require the original native identity and leave the replacement untouched despite its identical name.'],
  ['Terminal UI', '52-B', 'Offer only a writable attach while inspecting a saved result. Stay in the saved view. Permit a verified read-only pane without sending input.'],
  ['Build Order Renderer', '40-D', 'Give the packed viewer an unsupported document major. Refuse to display current waves. Compare a supported offline graph with the CLI’s path and blockers.'],
  ['Build Activity Board', '58-D', 'Reconnect board and editor to forty rows. Switch list, timeline and Kanban. Require no per-row GitHub reads and no remote polling under a budget hold.'],
  ['Command Widget', '15-C', 'Change the displayed Request evidence before confirmation. Mark the choice stale and submit nothing. A note in the preview emits no Command.'],
  ['Conversation Widget', '60-B', 'Cancel dictation and remove the composer before recorder startup completes. Release the late microphone and keep removed uploads out of the next draft.'],
  ['Ticket Details', '59-C', 'Revoke detail access while the board row is still visible. Clear its dialog contents and actions. Escape returns focus to the row.'],
  ['Experiment Viewer', '05-D', 'Render paired worksheet rows with one cost missing. Show available differences and missing coverage without invoking the independent-group analyzer.'],
  ['UI Kit', '47-D', 'Mount packed controls in two hosts. Remove the editor during a dialog at phone width. Restore focus locally and keep the remaining control usable.'],
  ['Voice Conversation', '75-C', 'Interrupt speech, correct the draft and confirm by text with audio disabled. Reopen the attempt and require one matching entry and receipt.'],
  ['Speech Transcription', '72-A', 'Skip a sequence number between provisional and committed text. Report a gap, preserve the draft and append no unverified phrase.'],
  ['Speech Synthesis', '73-A', 'Send two eight-byte chunks with a twelve-byte limit. Emit only the first. An idle source must reach the deadline without emitting bytes.'],
  ['ElevenLabs Adapter', '74-D', 'Change the default account mid-utterance, revoke the original and unload the adapter. Discard late frames without switching accounts or disabling native speech.'],
  ['Voice Comparison', '05-B', 'Replay the same provider exposure twice and reject a conflicting digest. A voice reservation without playback supplies no rating evidence.'],
  ['Stream Deck', '76-B', 'Disconnect between key press and release. Redraw another instance. The old key must issue zero calls. A new press with a lost reply stays pending.'],
  ['Phone App', '70-B', 'Simulate another responder winning while the phone loses its reply. Recover the verified Command or report unknown without resubmitting or claiming the phone won.'],
  ['Watch App', '71-B', 'Follow a stale mirrored notification while the phone shows another project. Offer a refreshed review of the original Request without submitting a Command from the watch.'],
  ['Push Relay', '69-C', 'Lose the simulated provider result and let retention expire. Inspect the saved intent without a second send or any claim of display.'],
  ['Web API Host', '46-C', 'Drop events between the client cursor and the next available update. Require resynchronization and release the producer on disconnect.'],
  ['Documentation Site', '56-A', 'Substitute a different digest under the same package version. Reject its installable claim in the page, search and agent index. Keep unrelated releases discoverable.'],
  ['Skill Directory', '42-B', 'Ask /aiur for offline graph inspection. Offer the installed renderer’s saved-file example. After removal show prerequisites without installing or loading unrelated guides.'],
  ['Skill Sync', '41-D', 'Upgrade a shared guide in only one client. Invalidate that client’s old delivery proof while leaving the other pinned helper usable.'],

  ['Configuration', '21-A', 'Resolve a workspace-only profile with an unknown provider field. Preserve it while disabled and reject it on activation without rewriting preferences.'],
  ['Shared Contracts', '04-B', 'Decode revision 9007199254740993 as text with an optional note in Rust and Node. Preserve identical digits and reject unsupported major 99.'],
  ['Consumer Tests', '77-B', 'Install a pinned package and guide in a clean Node project. Remove optional speech and require unchanged status. Report missing package managers as unverified.'],
  ['Behavior Comparison', '77-C', 'Replay a missed webhook and stale blocker through direct and dashboard paths. Compare upstream calls and effects. Require bounded retries and no starts from stale evidence.'],
  ['Dependency Checks', '12-B', 'Change a public export to private. Report even unchanged consumers that now cross the boundary. Missing language metadata cannot yield a clean verdict.'],
  ['Duplication and Growth', '12-C', 'Move eighty lines and modify only generated bytes. Count zero authored additions and flag digest drift despite unchanged file length.'],
  ['System Utilities', '31-B', 'Interrupt a record write. Let the reader see only the committed prefix and a gap. Keep the helper private to its caller.'],
]

const cases: Selection[] = [
  ['Slow worker setup', '27-D', 'Time sixteen isolated checkouts to test readiness including cache preparation. Verify one shared build, separate outputs and a measured cold fallback. Keep the native cache if it wins.'],
  ['Duplicate requests', '08-A', 'Repeat one scope change under different wording beside unrelated work touching the same file. Measure time to one correct owner, missed duplicates and false matches. Preserve every requirement.'],
  ['Slow delivery', '05-B', 'Compare direct delegation, runner only and full workflow under identical checks and concurrency. Record actual provider and build exposure once per trial. Compare verified time, including failed trials.'],
  ['Stuck work', '09-B', 'Delay and duplicate a dependency event after a worker exits with an open PR. Recover that PR and request review once, with no replacement worker. Time through verification.'],
  ['Unclear capacity', '30-C', 'Replay equal host rankings with identical quotas. Make the pinned machine stale. Require no placement there. Compare valid placement time, duplicate starts and quota violations against native scheduling.'],
  ['Mixed agents', '20-C', 'Time the native and authorized handoff paths to verified receipt. Lose the native reply before discovering Khala. Unknown receipt or denied permission prevents a second send.'],
  ['GitHub API limits', '02-B', 'Compare plain gh and shared reads for sixteen workers. Count calls and points. Delay a fill across an edit, discard stale results and keep live PR decisions separate.'],
  ['One small edit', '42-C', 'Time a direct wording change through required checks. With no repeated bottleneck return no recommendation, install nothing and start no scheduled work.'],
  ['Quota about to reset', '24-D', 'Race two effort increases against the last funded allowance. Reject a mismatched acknowledgement. Compare verified time, quality, actual effort, spend, early exhaustion and unused quota against the configured minimum.'],
  ['Agent cannot install a CLI', '23-D', 'Compare an authorized remote quota read with the same native snapshot. Match values and age without local installation. Hide account identity, report a missing grant and assume no wake capability.'],
]

const read = (file: string) => readFileSync(join(import.meta.dirname, file), 'utf8')
const archivePath = '../../archive/catalog.md'
const libraryPath = '../../library/src/catalog.json'
const catalog: {items: {id: string, name: string}[], internal: string[], cases: string[][]} = JSON.parse(read(libraryPath))
const inventory: {id: string, name: string, members: string[]}[] = JSON.parse(read('../../inventory.json'))
const graph: {tickets: {id: string, component: string}[]} = JSON.parse(read('../graph.json'))
const owners = new Map<string, string>()
const components = new Map(inventory.map(row => [row.id, displayName(row)]))
assert.equal(components.size, 78)
for (const component of inventory) {
  for (const member of component.members) {
    assert(!owners.has(member), 'Duplicate capability owner for ' + member)
    owners.set(member, component.id)
  }
}
assert.equal(owners.size, 113)
assert.deepEqual(catalog.internal, ['system-utilities'])
assert.deepEqual(catalog.items.map(item => item.id).sort(), [...owners.keys(), ...catalog.internal].sort())

const tickets = new Map(graph.tickets.map(row => [row.id, row.component]))
assert.deepEqual([...byTicket.keys()].sort(), [...tickets.keys()].sort())

// Archived labels are lookup keys only. Use current names throughout the proposed design.
const aliases = new Map([['Command Requests', 'Request Service'], ['Command Widget', 'Request Widget'], ['Terminal UI', 'TUI'], ['Provider Selection', 'Route Selection']])
const ids = new Map(catalog.items.map(item => [item.name, item.id]))
assert.equal(ids.size, catalog.items.length)
const historical: {group: string, name: string, line: number}[] = []
let group = ''
for (const [index, line] of read(archivePath).split('\n').entries()) {
  if (line.startsWith('## C')) group = line.slice(3)
  const row = line.match(/^\| \[([^\]]+)\]\(/)
  if (row) {
    assert(group && line.split('|')[2].trim(), 'Missing historical use on line ' + (index + 1))
    historical.push({group, name: row[1], line: index + 1})
  }
}

function selections(data: Selection[], names: string[], total: number) {
  const table = new Map(data.map(([name, ticket, exercise]) => [name, {ticket: 'V1-' + ticket, exercise}]))
  assert.equal(names.length, total)
  assert.equal(table.size, total)
  assert.equal(data.length, total)
  assert.deepEqual([...table.keys()].sort(), [...names].sort())
  return table
}
const archived = selections(archive, historical.map(row => row.name), 96)
const scenarios = selections(cases, catalog.cases.map(row => row[0]), 10)
const used = new Set<string>()
const link = (text: string, file: string) => '[' + text + '](' + file + ')'
const component = (id: string) => {
  assert(components.has(id), id)
  return link(id + ' ' + components.get(id), '../components/' + id + '.md')
}
const header = [
  '| Source | Primary | Peer | Ticket and review | Proposed regression or handoff |',
  '| --- | --- | --- | --- | --- |',
]
function row(label: string, source: string, selection: {ticket: string, exercise: string}, primary: string) {
  const {ticket, exercise} = selection
  const review = byTicket.get(ticket)
  assert(review && review.ticket.component === primary && tickets.get(ticket) === primary, label + ' has wrong ticket ' + ticket)
  assert.notEqual(review.peer, primary)
  assert(read('../tickets/' + ticket + '.md').includes('## Acceptance and verification'), ticket)
  const [file, anchor] = review.path.split('#')
  assert.equal(anchor, ticket.toLowerCase())
  const section = read(file).split('### ' + ticket + '\n')[1]?.split('\n### ')[0]
  assert(section?.includes(review.check) && section.includes(review.peer), 'Refresh the ticket review with node check.mts --write for ' + ticket)
  assert(exercise.trim() && !exercise.includes('|'), label)
  const packet = link(ticket, '../tickets/' + ticket + '.md')
  const check = link('check', review.path)
  return '| ' + [link(label, source), component(primary), component(review.peer), packet + ' · ' + check, exercise].join(' | ') + ' |'
}

const out = [
  '# From standalone uses to integration checks',
  '',
  'The [historical worksheet](' + archivePath + ') proposed **96 uses**. All were pending decisions about tasks someone wanted to perform. The [ten library scenarios](' + libraryPath + ') compare ways to solve recurring problems and can revisit the same tasks.',
  '',
  'The [historical evidence review](README.md#historical-evidence) counts **' + evidenceCases.length + ' cases** independently. It includes repairs, measurements and design risks. A single incident can motivate several checks across multiple uses. Neither count measures unique incidents.',
  '',
  'Each row pairs one proposed acceptance exercise with the responsible component and the peer identified by its ticket review. Follow the ticket for the original scope and the check for the specific interaction. These are tests to run, with no claim of passing or shipping. A peer can be simulated. This table adds no installation or scheduling dependencies.',
  '',
  '## Library scenarios',
  '',
  'Use the source link for each comparison method and stopping rule. Start with the simplest available route. For the single wording change, the library selects no capability. BO-42 checks that Aiur stays out of the way.',
  '',
  ...header,
]
const caseLines = read(libraryPath).split('\n')
for (const entry of catalog.cases) {
  const [name, , , members] = entry
  assert.equal(entry.length, 6)
  const candidates = members.split(/\s+/).filter(Boolean).map(member => {
    assert(owners.has(member), member)
    return owners.get(member)
  })
  const selection = scenarios.get(name)!
  const primary = tickets.get(selection.ticket)!
  if (name === 'One small edit') {
    assert.equal(members, '')
    assert.equal(primary, 'BO-42')
  } else assert(candidates.includes(primary), 'Scenario owner missing from ' + name)
  const line = caseLines.findIndex(text => text.trimStart().startsWith('[' + JSON.stringify(name) + ','))
  assert(line >= 0, 'Cannot locate ' + name)
  out.push(row(name, libraryPath + '#L' + (line + 1), selection, primary))
}
out.push('',
  '## Historical uses',
  '',
  'The 96 rows correspond to **95 distinct public capabilities** and one [internal helper](../../REGISTRY.md#internal-support). BO-31 supplies the record-import check for that helper and gains no new public operation. Related uses often share one component.',
  '',
  'The earlier question and widget names now appear as Request Service and Request Widget. An agent opens a Request. A user or authorized Executor responds with a Command. Terminal UI appears as TUI. The old provider choice maps to Route Selection within Model Registry. The source links preserve the original wording.',
)
let previous = ''
for (const {group, name, line} of historical) {
  if (previous !== group) {
    out.push('', '### ' + group.replace('Commands & Decisions', 'Requests and Commands'), '', ...header)
    previous = group
  }
  const title = aliases.get(name) ?? name
  const capability = ids.get(title)
  assert(capability && !used.has(capability), title)
  used.add(capability)
  const primary = capability === 'system-utilities' ? 'BO-31' : owners.get(capability)!
  out.push(row(title, archivePath + '#L' + line, archived.get(name)!, primary))
}
assert(used.has('system-utilities') && used.size === 96)
out.push('', 'Regenerate with Node 24 from this directory using `node uses.mts --write`. Run `node uses.mts` to check the mapping and compare the generated file offline.', '')
const output = out.join('\n')
assert(process.argv.length === 2 || (process.argv.length === 3 && process.argv[2] === '--write'), 'Usage: node uses.mts [--write]')
if (process.argv[2] === '--write') writeFileSync(join(import.meta.dirname, 'USES.md'), output)
else assert.equal(read('USES.md'), output, 'Regenerate USES.md with node uses.mts --write')
console.log('Validated 96 historical uses and 10 library scenarios against inventory, packets and review checks.')
