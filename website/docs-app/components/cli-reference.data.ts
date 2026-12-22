import { strict as assert } from 'node:assert'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { defineLoader } from 'vitepress'
import { research } from '../scripts/audit'

const effects = { read: 'Read', preview: 'Preview', change: 'Change', execute: 'Run' }
type Port = { entry: string, cli?: string, effect: string }
type Command = { command: string, effect: string, purpose: string }
declare const data: Command[]
export { data }

// Keep wording local. The pinned V1 declarations own command spellings and effects.
const descriptions: Record<string, string> = {
  'aiur --help': 'List commands available in this installation.',
  'agent.run': 'Start a single agent attempt in the selected workspace.',
  'analytics.delivery': 'Read delivery times, unfinished work and gaps in the records.',
  'branch.health': 'Check the required tests for the current branch tip.',
  'claim.acquire': 'Reserve a specific piece of work for one holder.',
  'code.delta': 'Compare code and ownership changes against a fixed base.',
  'code.edges': 'Find forbidden imports and dependency cycles.',
  'config.explain': 'Show the effective setting, its source and any limits.',
  'experiment.plan': 'Define the study and cutoff without starting a trial.',
  'fleet.show': 'List authorized machines and how fresh their reports are.',
  'gateway.inspect': 'Check which operations a machine gateway permits.',
  'inbox.list': 'List unresolved items without acknowledging them.',
  'merge.enqueue': 'Queue a reviewed revision for merging.',
  'order.show': 'Read a saved build order from standard input and show blocked work.',
  'pr.verify': 'Check review evidence against the exact pull request revision.',
  'project.inspect': 'Inspect a project on the selected machine.',
  'provider.choose': 'Rank eligible models and accounts for a task.',
  'queue.preview': 'Show the proposed work order, assignments and holds.',
  'quota.windows': 'Read remaining account allowances and reset times.',
  'request.list': 'List the Requests you can see.',
  'request.open': 'Ask for a decision and record the available choices.',
  'request.read': 'Read a Request and its current decision.',
  'request.respond': 'Record the answer to a specific Request revision as a Command.',
  'review.explain': 'Explain how review rules apply to the findings.',
  'run.show': 'Inspect one attempt, its outcome and any missing evidence.',
  'scheduler.plan': 'Match eligible tasks to machines without reserving them.',
  'skills.apply': 'Apply an approved skill installation plan.',
  'spend.quote': 'Estimate the cost against spending limits without reserving funds.',
  'telemetry.import': 'Import recorded events and resume from the saved position.',
  'tests.assess': 'Check a specific release against saved test results.',
  'ticket.block': 'Record a blocking condition and how to clear it.',
  'ticket.pause': 'Put a manual or timed hold on a ticket.',
  'ticket.resume': 'Lift the selected pause without starting a worker.',
  'ticket.show': 'Show the ticket state, holds and delivery evidence.',
  'ticket.start': 'Check eligibility and ownership, then request a worker.',
  'ticket.unblock': 'Clear one manual blocker and keep other holds in place.',
  'transcript.show': 'Read the permitted history of a run and session.',
  'usage.ticket': 'Read token usage for the specified ticket ID.',
  'workflow.plan': 'Show the next steps allowed by a workflow.',
  'workspace.prepare': 'Prepare an isolated workspace for the selected work.',
  'workspace.report': 'Preview which workspaces to keep, move or remove.',
  'workspace.cleanup': 'Recheck ownership and apply the approved cleanup plan.'
}

const base = research + '/implementation/'
const interfaces = base + 'integration/interfaces.json'
const groups = base + 'integration/groups.json'
const guides = base + 'guides/40-52.json'
const donate = 'docs/spec/volunteer-agents.md'

// The planned Donate integration has its own specification, separate from the local helper.
const donorActions: Record<string, [string, string]> = {
  'aiur donate preview PROJECT --component URL': ['Preview', 'Check the project and component URL without starting work.'],
  status: ['Read', 'Check the current donation and remaining authorization.'],
  once: ['Run', 'Request one eligible attempt within the approved limits.'],
  watch: ['Watch', 'Monitor eligible work under the donor’s recurring permission.'],
  pause: ['Change', 'Pause new contributions.'],
  resume: ['Change', 'Resume eligibility checks within the existing authorization.'],
  revoke: ['Change', 'Stop new work and request cancellation of active work.'],
  history: ['Read', 'Review past donations and their outcomes.']
}

export default defineLoader({
  watch: [interfaces, groups, guides, donate].map(path => '../../../' + path),
  load() {
    const read = (path: string) => JSON.parse(readFileSync(resolve('../..', path), 'utf8'))
    const surfaces: (Port & { capability: string, more?: Port[] })[] = read(interfaces)
    const guide = read(guides).find((g: { id: string }) => g.id === 'BO-45')
    const rows: Command[] = []
    for (const surface of surfaces) {
      for (const port of [surface, ...(surface.more ?? [])]) {
        let command = surface.capability === 'cli' ? port.entry : port.cli
        if (!command) continue
        if (port.entry === 'order.show') {
          command += ' --stdin --json'
          assert(guide.example[0].includes(command), 'Check the saved build order example')
        }
        const purpose = descriptions[port.entry]
        assert(purpose && Object.hasOwn(effects, port.effect), 'Missing CLI guide for ' + command)
        rows.push({ command, purpose, effect: effects[port.effect as keyof typeof effects] })
      }
    }
    const listings: { capability?: { id: string, cli: string } }[] = read(groups)
    const updates = listings.find(g => g.capability?.id === 'updates')?.capability
    assert(updates && updates.cli === 'aiur updates check', 'Check the proposed Updates command')
    rows.push({ command: updates.cli, purpose: 'Read provider changes without starting work.', effect: effects.read })
    const spec = readFileSync(resolve('../..', donate), 'utf8').split('\n').find(line => line.startsWith('| CLI |'))
    assert(spec, 'Missing planned Donate CLI')
    const published = [...spec.matchAll(/`([^`]+)`/g)].map(match => match[1])
    assert.deepEqual(published.sort(), Object.keys(donorActions).sort(), 'Check the proposed Donate commands')
    for (const [action, [effect, purpose]] of Object.entries(donorActions)) {
      const command = action.startsWith('aiur ') ? action : 'aiur donate ' + action
      rows.push({ command, purpose, effect })
    }
    assert.equal(new Set(rows.map(r => r.command)).size, rows.length, 'Duplicate CLI command')
    return rows.sort((a, b) => a.command.localeCompare(b.command, 'en'))
  }
})
