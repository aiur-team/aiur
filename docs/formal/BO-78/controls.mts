import assert from 'node:assert/strict'
import test from 'node:test'
import { advise, rules, type Rules } from './rules.mts'
import { checkAdvice, explore } from './search.mts'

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
  for (const part of [{ paused: false }, { blocked: false }, { claim: 'free' }, { budget: true }] as const)
    fails(() => checkAdvice(child => advise({ ...child, ...part })), /delegated work that is not free/)
  fails(
    () => checkAdvice(child => advise({ ...child, question: 'none' })),
    /kept a decision from the person|delegated work that is not free/
  )
  fails(
    () => checkAdvice(child => advise({ ...child, question: child.question === 'human only' ? 'anyone' : child.question })),
    /named the wrong reason|kept a decision from the person/
  )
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
    [{ mayAnswer: world => rules.mayAnswer({ ...world, human: false }) }, /answered for the person/],
    [{ mayAnswer: world => rules.mayAnswer({ ...world, seen: world.revision }) }, /answered an old question/],
    [{ mayAnswer: world => rules.mayAnswer({ ...world, answer: null }) }, /replaced an answer that already won/],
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
    4608
  )
  assert.equal(
    explore({
      ...rules,
      mayDelegate: (world, key) => rules.mayDelegate({ ...world }, key),
      mayAnswer: world => rules.mayAnswer({ ...world }),
      mayResume: world => rules.mayResume({ ...world }),
      mayClear: world => rules.mayClear({ ...world })
    }),
    676
  )
})
