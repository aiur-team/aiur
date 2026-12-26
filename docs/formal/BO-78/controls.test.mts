import assert from 'node:assert/strict'
import test from 'node:test'
import { advise, rules, type Child, type Reply, type Responder, type Rules, type World } from './rules.mts'
import { checkAdvice, explore } from './search.test.mts'

test('negative control: each check catches a real weaker rule, for the expected reason', () => {
  const fails = (work: () => unknown, message: RegExp) => assert.throws(work, { name: 'AssertionError', message })
  fails(
    () => checkAdvice(child => advise({ ...child, allowed: true })),
    /spoke about a child outside the grant|delegated work that is not free/
  )
  // Reading a missing record as "nothing there", and a lost reply as "not started".
  fails(
    () => checkAdvice(child => advise({ ...child, complete: true })),
    /trusted an incomplete record|delegated work that is not free/
  )
  fails(
    () => checkAdvice(child => advise({ ...child, attempt: child.attempt === 'no answer' ? 'none' : child.attempt })),
    /delegated work that is not free|did not look at the attempt/
  )
  for (const part of [{ paused: null }, { blocked: false }] as const)
    fails(() => checkAdvice(child => advise({ ...child, ...part })), /hid a hold/)
  for (const part of [{ claim: 'free' }, { budget: true }] as const)
    fails(() => checkAdvice(child => advise({ ...child, ...part })), /delegated work that is not free/)
  fails(
    () => checkAdvice(child => advise({ ...child, question: 'none' })),
    /kept a decision from the person|delegated work that is not free/
  )
  fails(
    () => checkAdvice(child => advise({ ...child, question: child.question === 'human only' ? 'anyone' : child.question })),
    /named the wrong reason|kept a decision from the person/
  )
  // Leaving out the pause, or its owner, beside another reason.
  const holds = (change: (all: string[]) => string[]) => (child: Child) => {
    const found = advise(child)
    return typeof found === 'object' ? { ...found, holds: change(found.holds) } : found
  }
  fails(() => checkAdvice(holds(all => all.slice(0, 1))), /hid a hold/)
  fails(() => checkAdvice(holds(all => all.map(hold => hold.replace('another agent', 'user')))), /hid a hold/)
  const respond = (change: (world: World, by: Responder, to: number) => [World, Responder, number]): Partial<Rules> => ({
    respond: (world, by, to) => rules.respond(...change(world, by, to))
  })
  const reworded = (from: Reply, to: Reply): Partial<Rules> => ({
    respond: (world, by, revision) => {
      const reply = rules.respond(world, by, revision)
      return reply === from ? to : reply
    }
  })
  const weaker: [Partial<Rules>, RegExp][] = [
    // Trusting its own memory instead of the record of the owner.
    [
      {
        mayDelegate: (world, key) =>
          rules.mayDelegate({ ...world, attempts: { ...world.attempts, [key]: world.heard[key] ? 'running' : null } }, key)
      },
      /started one child twice/
    ],
    [
      {
        mayDelegate: (world, key) =>
          rules.mayDelegate(
            { ...world, attempts: { ...world.attempts, [key]: world.attempts[key] === 'finished' ? null : world.attempts[key] } },
            key
          )
      },
      /started one child twice/
    ],
    [
      { mayDelegate: (world, key) => rules.mayDelegate({ ...world, right: world.right === 'read' ? 'full' : world.right }, key) },
      /acted without the right/
    ],
    [{ mayDelegate: (world, key) => rules.mayDelegate({ ...world, blocked: false }, key) }, /started held work/],
    [respond((world, by, to) => [{ ...world, human: false }, by, to]), /answered for the person/],
    [respond((world, by) => [world, by, world.revision]), /answered an old question/],
    [respond((world, by, to) => [{ ...world, answer: null }, by, to]), /replaced an answer that already won/],
    [
      respond((world, by, to) => [{ ...world, open: true, right: 'full' }, by, to]),
      /told someone without the right|acted without the right/
    ],
    // Hiding the lost race, or giving one reason for everything.
    [reworded('lost', 'already yours'), /hid a lost race/],
    [reworded('old question', 'lost'), /gave the wrong reason/],
    [reworded('for a person', 'denied'), /gave the wrong reason/],
    [reworded('already yours', 'lost'), /gave the wrong reason/],
    // Showing the answer to someone who may only read the attempts, or anything to no one.
    [
      { recover: world => rules.recover({ ...world, right: world.right === 'read' ? 'full' : world.right }) },
      /showed the answer to a reader/
    ],
    [
      { recover: world => rules.recover({ ...world, right: world.right === 'none' ? 'read' : world.right }) },
      /told someone without the right/
    ],
    // Taking both holds away at once, and a right that comes back by itself.
    [{ resumed: { paused: false, blocked: false } }, /ended the block without an answer/],
    [{ mayClear: () => true }, /ended the block without an answer/],
    [{ reopened: world => ({ ...world, right: 'full' }) }, /returned with other rights/],
    // Starting open work again on return.
    [
      { reopened: world => ({ ...world, attempts: { X: world.attempts.X ?? 'running', Y: world.attempts.Y } }) },
      /the session changed the work/
    ],
    [{ mayDelegate: () => false }, /nothing can be delegated/]
  ]
  for (const [part, reason] of weaker) fails(() => explore({ ...rules, ...part }), reason)
  // The unchanged rules pass in the same kind of wrapper.
  assert.equal(
    checkAdvice(child => advise({ ...child })),
    6912
  )
  assert.equal(
    explore({
      ...rules,
      mayDelegate: (world, key) => rules.mayDelegate({ ...world }, key),
      respond: (world, by, to) => rules.respond({ ...world }, by, to),
      recover: world => rules.recover({ ...world }),
      mayResume: world => rules.mayResume({ ...world }),
      mayClear: world => rules.mayClear({ ...world })
    }),
    476
  )
})
