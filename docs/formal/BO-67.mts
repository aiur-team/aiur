import assert from 'node:assert/strict'
import test from 'node:test'

// MCP Builder. A model of its decisions, not a check of the shipped recipe.
// Sources: components/BO-67.md, reviews V1-67-A to V1-67-C and the V1-67-C row
// of methods.json.
// Domains: 3,645 choices from up to three host operations; 20,808 calls where
// the operation behind a tool, access or the scenes change while a call waits.
export const contract = {
  owner: 'BO-67',
  scope: 'Which operation of an app becomes a tool, and what a call of that tool may reach and return.',
  assumptions: [
    'The host declares the owner, name, version and effect of each operation truthfully. A declared read writes nothing.',
    'The SDK decodes input and output faithfully.',
    'The handler of the host checks access itself when it starts.',
  ],
  invariants: [
    'Only a selected read becomes a tool. Everything else stays absent, not just refused.',
    'A short name that two owners use is ambiguous, and nobody guesses. A write waits for confirmation rules of its owner.',
    'A call runs only if owner, name, version and effect are still the selected ones when the handler starts.',
    'The tool returns what a direct call returns at that moment: the same scenes, the same denial, the same input error.',
    'A refused call starts no handler, and no call of a tool changes anything.',
  ],
  progress: 'A selected read that did not change answers every valid call of a member.',
  exclusions: [
    'Whether a tool is useful and well described. A person judges that.',
    'A real SDK, client and handler, and calling the example without Aiur. Those need the two consumers of V1-67-C.',
    'Writes. They are never bound here.',
  ],
  tickets: {
    'V1-67-A': 'plan: one exact read, ambiguous for a shared short name, and nothing for what was not selected.',
    'V1-67-B': 'call: input and access give the same errors as the host, and a changed operation is stopped before its handler.',
    'V1-67-C': 'call against direct: equal results, and an unselected tool is unknown and changes nothing.',
  },
} as const

export type Operation = { owner: 'editor' | 'other', name: 'listScenes' | 'deleteScene', major: 1 | 2, effect: 'read' | 'write' }
export type Binding = { tool: string, operation: Operation }
export function plan(operations: readonly Operation[], selected: string): Binding | 'unknown' | 'ambiguous' | 'confirmation required' {
  const found = operations.filter(({ owner, name }) => selected === owner + '.' + name || selected === name)
  if (found.length === 0) return 'unknown'
  if (found.length > 1) return 'ambiguous'
  const [operation] = found
  return operation.effect === 'read' ? { tool: operation.owner + '.' + operation.name, operation } : 'confirmation required'
}

// What the host has at one moment.
export type Host = { operation: Operation | null, member: boolean, scenes: readonly string[] }
export type Reply = { scenes: readonly string[] } | 'invalid input' | 'denied' | 'unknown tool' | 'changed'
export const direct = ({ member, scenes }: Host, project: string | null): Reply => project === null ? 'invalid input' : member && project === 'P' ? { scenes } : 'denied'
const same = (a: Operation, b: Operation | null) => b !== null && a.owner === b.owner && a.name === b.name && a.major === b.major && a.effect === b.effect
// `listed` is the host when the call came in. `now` is the host when it runs.
export function call(binding: Binding, tool: string, project: string | null, _listed: Host, now: Host): { reply: Reply, handlers: 0 | 1 } {
  if (tool !== binding.tool) return { reply: 'unknown tool', handlers: 0 }
  if (!same(binding.operation, now.operation)) return { reply: 'changed', handlers: 0 }
  if (project === null) return { reply: 'invalid input', handlers: 0 }
  return { reply: direct(now, project), handlers: 1 }
}

const list: Operation = { owner: 'editor', name: 'listScenes', major: 1, effect: 'read' }
const remove: Operation = { owner: 'editor', name: 'deleteScene', major: 1, effect: 'write' }
const binding: Binding = { tool: 'editor.listScenes', operation: list }
const host: Host = { operation: list, member: true, scenes: ['forest', 'lake'] }

test('allowed: one selected read gives the same scenes as the app', () => {
  assert.deepEqual(plan([list, remove], 'editor.listScenes'), binding)
  assert.deepEqual(call(binding, 'editor.listScenes', 'P', host, host), { reply: { scenes: ['forest', 'lake'] }, handlers: 1 })
})

test('refused: a shared short name, a write, an unselected tool and a write under the old name', () => {
  assert.equal(plan([list, { ...list, owner: 'other' }], 'listScenes'), 'ambiguous')
  assert.equal(plan([list, remove], 'editor.deleteScene'), 'confirmation required')
  assert.deepEqual(call(binding, 'editor.deleteScene', 'P', host, host), { reply: 'unknown tool', handlers: 0 })
  assert.deepEqual(call(binding, 'editor.listScenes', 'P', host, { ...host, operation: { ...list, effect: 'write' } }), { reply: 'changed', handlers: 0 })
  assert.deepEqual(call(binding, 'editor.listScenes', null, host, host), { reply: 'invalid input', handlers: 0 })
})

test('recovery: access that ended while a call waited gives a denial, and a new selection binds the new version', () => {
  assert.deepEqual(call(binding, 'editor.listScenes', 'P', host, { ...host, member: false }).reply, 'denied')
  const next: Operation = { ...list, major: 2 }, chosen = plan([next], 'editor.listScenes')
  assert.equal(call(binding, 'editor.listScenes', 'P', host, { ...host, operation: next }).reply, 'changed')
  assert.ok(typeof chosen === 'object')
  assert.deepEqual(call(chosen, 'editor.listScenes', 'P', host, { ...host, operation: next }).reply, { scenes: ['forest', 'lake'] })
})

function choices<T>(items: readonly T[], length: number): T[][] {
  return length === 0 ? [[]] : choices(items, length - 1).flatMap(start => items.map(item => [...start, item]))
}
const flags = [false, true]
const operations: Operation[] = (['editor', 'other'] as const).flatMap(owner => (['listScenes', 'deleteScene'] as const).flatMap(name => ([1, 2] as const).flatMap(major => (['read', 'write'] as const).map(effect => ({ owner, name, major, effect })))))

function checkPlans(rule: typeof plan) {
  let plans = 0
  const offered = [null, ...operations.filter(operation => operation.major === 1)]
  for (const picked of choices(offered, 3)) for (const selected of ['editor.listScenes', 'editor.deleteScene', 'listScenes', 'other.listScenes', 'scenes']) {
    const there = picked.filter(item => item !== null), result = rule(there, selected)
    // Every operation that a reader of the name could mean.
    const meant = there.filter(({ owner, name }) => [`${owner}.${name}`, name].includes(selected))
    if (typeof result === 'object') {
      assert.notEqual(meant.length, 0, 'bound something that is not there')
      assert.equal(meant.length, 1, 'guessed between operations')
      assert.equal(result.operation.effect, 'read', 'bound a write')
      assert.deepEqual(result, { tool: `${meant[0].owner}.${meant[0].name}`, operation: meant[0] }, 'bound something else')
    } else assert.equal(result, meant.length === 0 ? 'unknown' : meant.length > 1 ? 'ambiguous' : meant[0].effect === 'write' ? 'confirmation required' : 'a binding', 'wrong reason')
    plans++
  }
  return plans
}

function checkCalls(rule: typeof call) {
  let calls = 0
  const ops = [null, ...operations]
  for (const before of ops) for (const after of ops) for (const wasMember of flags) for (const member of flags) for (const project of ['P', 'Q', null]) for (const tool of ['editor.listScenes', 'editor.deleteScene', 'listScenes']) for (const scenes of [['forest', 'lake'], []]) {
    const now: Host = { operation: after, member, scenes }, { reply, handlers } = rule(binding, tool, project, { operation: before, member: wasMember, scenes: ['old'] }, now)
    const mine = tool === 'editor.listScenes', still = JSON.stringify(after) === JSON.stringify(list)
    if (handlers) {
      assert.ok(mine, 'ran for a tool that does not exist')
      assert.notEqual(after?.effect, 'write', 'ran a write')
      assert.ok(still, 'ran a changed operation')
    }
    if (typeof reply === 'object') assert.ok(handlers === 1 && member && project === 'P', 'showed scenes without access')
    if (mine && still) assert.deepEqual(reply, direct(now, project), 'the tool and the app disagree')
    else if (mine) assert.equal(reply, 'changed', 'wrong reason')
    else assert.equal(reply, 'unknown tool', 'knew a tool that does not exist')
    if (project === null) assert.equal(handlers, 0, 'ran with invalid input')
    calls++
  }
  return calls
}

test('exhaustive: 3,645 selections bind one exact read or nothing', () => assert.equal(checkPlans(plan), 9 ** 3 * 5))
test('exhaustive: 20,808 calls equal the direct call or start no handler', () => assert.equal(checkCalls(call), 17 ** 2 * 4 * 3 * 3 * 2))

test('negative control: each check catches a real weaker rule, for the expected reason', () => {
  const fails = (work: () => unknown, message: RegExp) => assert.throws(work, { name: 'AssertionError', message })
  // Taking the first of two owners, and offering a write as a tool.
  fails(() => checkPlans((all, selected) => { const found = plan(all, selected); return found === 'ambiguous' ? plan([all.find(item => selected.endsWith(item.name))!], selected) : found }), /guessed between operations/)
  fails(() => checkPlans((all, selected) => { const found = plan(all, selected); return found === 'confirmation required' ? { tool: selected, operation: all.find(item => selected.endsWith(item.name))! } : found }), /bound a write/)
  fails(() => checkPlans((all, selected) => plan(all, selected.split('.').at(-1)!)), /bound something that is not there/)
  // Trusting the list, comparing only names, or only the version.
  fails(() => checkCalls((bound, tool, project, listed, now) => call(bound, tool, project, listed, same(bound.operation, listed.operation) ? { ...now, operation: listed.operation } : now)), /ran a (write|changed operation)/)
  fails(() => checkCalls((bound, tool, project, listed, now) => call(bound, tool, project, listed, { ...now, operation: now.operation && { ...now.operation, effect: 'read' } })), /ran a write/)
  for (const part of [{ owner: 'editor' }, { name: 'listScenes' }, { major: 1 }] as const) fails(() => checkCalls((bound, tool, project, listed, now) => call(bound, tool, project, listed, { ...now, operation: now.operation && { ...now.operation, ...part } })), /ran a changed operation/)
  // Access and scenes from the time of the list.
  fails(() => checkCalls((bound, tool, project, listed, now) => call(bound, tool, project, listed, { ...now, member: listed.member })), /showed scenes without access|the tool and the app disagree/)
  fails(() => checkCalls((bound, tool, project, listed, now) => call(bound, tool, project, listed, { ...now, scenes: listed.scenes })), /the tool and the app disagree/)
  // Finding a tool by the end of its name, and turning a denial into an empty list.
  fails(() => checkCalls((bound, tool, project, listed, now) => call(bound, tool === 'listScenes' ? bound.tool : tool, project, listed, now)), /knew a tool that does not exist/)
  fails(() => checkCalls((bound, tool, project, listed, now) => { const found = call(bound, tool, project, listed, now); return found.reply === 'denied' ? { ...found, reply: { scenes: [] } } : found }), /showed scenes without access/)
  // The unchanged rules pass in the same kind of wrapper.
  assert.equal(checkPlans((all, selected) => plan([...all], selected)), 3645)
  assert.equal(checkCalls((bound, tool, project, listed, now) => call({ ...bound }, tool, project, listed, { ...now })), 20808)
})
