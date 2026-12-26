import assert from 'node:assert/strict'
import test from 'node:test'
import { plan, same, call } from './rules.mts'
import { checkPlans, checkCalls } from './search.test.mts'

test('negative control: each check catches a real weaker rule, for the expected reason', () => {
  const fails = (work: () => unknown, message: RegExp) => assert.throws(work, { name: 'AssertionError', message })
  // Taking the first of two owners, and offering a write as a tool.
  fails(
    () =>
      checkPlans((all, selected) => {
        const found = plan(all, selected)
        return found === 'ambiguous' ? plan([all.find(item => selected.endsWith(item.name))!], selected) : found
      }),
    /guessed between operations/
  )
  fails(
    () =>
      checkPlans((all, selected) => {
        const found = plan(all, selected)
        return found === 'confirmation required'
          ? { tool: selected, operation: all.find(item => selected.endsWith(item.name))! }
          : found
      }),
    /bound a write/
  )
  fails(() => checkPlans((all, selected) => plan(all, selected.split('.').at(-1)!)), /bound something that is not there/)
  // Keeping the object of the host instead of a copy.
  fails(
    () =>
      checkPlans((all, selected) => {
        const found = plan(all, selected)
        return typeof found === 'object' ? { ...found, operation: all.find(item => same(found.operation, item))! } : found
      }),
    /the binding follows the object of the host/
  )
  // Trusting the list, comparing only names, or only the version.
  fails(
    () =>
      checkCalls((bound, tool, project, listed, now) =>
        call(
          bound,
          tool,
          project,
          listed,
          same(bound.operation, listed.operation) ? { ...now, operation: listed.operation } : now
        )
      ),
    /ran a (write|changed operation)/
  )
  fails(
    () =>
      checkCalls((bound, tool, project, listed, now) =>
        call(bound, tool, project, listed, { ...now, operation: now.operation && { ...now.operation, effect: 'read' } })
      ),
    /ran a write/
  )
  for (const part of [{ owner: 'editor' }, { name: 'listScenes' }, { major: 1 }] as const)
    fails(
      () =>
        checkCalls((bound, tool, project, listed, now) =>
          call(bound, tool, project, listed, { ...now, operation: now.operation && { ...now.operation, ...part } })
        ),
      /ran a changed operation/
    )
  // Access and scenes from the time of the list.
  fails(
    () =>
      checkCalls((bound, tool, project, listed, now) => call(bound, tool, project, listed, { ...now, member: listed.member })),
    /showed scenes without access|the tool and the app disagree/
  )
  fails(
    () =>
      checkCalls((bound, tool, project, listed, now) => call(bound, tool, project, listed, { ...now, scenes: listed.scenes })),
    /the tool and the app disagree/
  )
  // Finding a tool by the end of its name, and turning a denial into an empty list.
  fails(
    () =>
      checkCalls((bound, tool, project, listed, now) =>
        call(bound, tool === 'listScenes' ? bound.tool : tool, project, listed, now)
      ),
    /knew a tool that does not exist/
  )
  fails(
    () =>
      checkCalls((bound, tool, project, listed, now) => {
        const found = call(bound, tool, project, listed, now)
        return found.reply === 'denied' ? { ...found, reply: { scenes: [] } } : found
      }),
    /showed scenes without access/
  )
  // The unchanged rules pass in the same kind of wrapper.
  assert.equal(
    checkPlans((all, selected) => plan([...all], selected)),
    3645
  )
  assert.equal(
    checkCalls((bound, tool, project, listed, now) => call({ ...bound }, tool, project, listed, { ...now })),
    20808
  )
})
