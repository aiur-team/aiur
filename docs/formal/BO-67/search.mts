import assert from 'node:assert/strict'
import test from 'node:test'
import { plan, type Host, direct, call, list, binding, operations } from './rules.mts'

function choices<T>(items: readonly T[], length: number): T[][] {
  return length === 0 ? [[]] : choices(items, length - 1).flatMap(start => items.map(item => [...start, item]))
}

const flags = [false, true]

/** Tries every selection from up to three operations. */
export function checkPlans(rule: typeof plan) {
  let plans = 0
  const offered = [null, ...operations.filter(operation => operation.major === 1)]
  for (const picked of choices(offered, 3))
    for (const selected of ['editor.listScenes', 'editor.deleteScene', 'listScenes', 'other.listScenes', 'scenes']) {
      const there = picked.filter(item => item !== null),
        result = rule(there, selected)
      // Every operation that a reader of the name could mean.
      const meant = there.filter(({ owner, name }) => [`${owner}.${name}`, name].includes(selected))
      if (typeof result === 'object') {
        assert.notEqual(meant.length, 0, 'bound something that is not there')
        assert.equal(meant.length, 1, 'guessed between operations')
        assert.equal(result.operation.effect, 'read', 'bound a write')
        assert.deepEqual(result, { tool: `${meant[0].owner}.${meant[0].name}`, operation: meant[0] }, 'bound something else')
        assert.notEqual(result.operation, meant[0], 'the binding follows the object of the host')
      } else
        assert.equal(
          result,
          meant.length === 0
            ? 'unknown'
            : meant.length > 1
              ? 'ambiguous'
              : meant[0].effect === 'write'
                ? 'confirmation required'
                : 'a binding',
          'wrong reason'
        )
      plans++
    }
  return plans
}

/** Compares every call with a direct call at the same moment. */
export function checkCalls(rule: typeof call) {
  let calls = 0
  const ops = [null, ...operations]
  for (const before of ops)
    for (const after of ops)
      for (const wasMember of flags)
        for (const member of flags)
          for (const project of ['P', 'Q', null])
            for (const tool of ['editor.listScenes', 'editor.deleteScene', 'listScenes'])
              for (const scenes of [['forest', 'lake'], []]) {
                const now: Host = { operation: after, member, scenes },
                  { reply, handlers } = rule(
                    binding,
                    tool,
                    project,
                    { operation: before, member: wasMember, scenes: ['old'] },
                    now
                  )
                const mine = tool === 'editor.listScenes',
                  still = JSON.stringify(after) === JSON.stringify(list)
                if (handlers) {
                  assert.ok(mine, 'ran for a tool that does not exist')
                  assert.notEqual(after?.effect, 'write', 'ran a write')
                  assert.ok(still, 'ran a changed operation')
                }
                if (typeof reply === 'object')
                  assert.ok(handlers === 1 && member && project === 'P', 'showed scenes without access')
                if (mine && still) assert.deepEqual(reply, direct(now, project), 'the tool and the app disagree')
                else if (mine) assert.equal(reply, 'changed', 'wrong reason')
                else assert.equal(reply, 'unknown tool', 'knew a tool that does not exist')
                if (project === null) assert.equal(handlers, 0, 'ran with invalid input')
                calls++
              }
  return calls
}

test('exhaustive: 3,645 selections bind one exact read or nothing', () => assert.equal(checkPlans(plan), 9 ** 3 * 5))

test('exhaustive: 20,808 calls equal the direct call or start no handler', () =>
  assert.equal(checkCalls(call), 17 ** 2 * 4 * 3 * 3 * 2))
