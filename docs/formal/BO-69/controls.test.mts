import assert from 'node:assert/strict'
import test from 'node:test'
import { day, provider, inspect, rules, type Rules } from './rules.mts'
import { checkLooks, explore } from './search.test.mts'

test('negative control: each check catches a real weaker rule, for the expected reason', () => {
  const fails = (work: () => unknown, message: RegExp) => assert.throws(work, { name: 'AssertionError', message })
  fails(
    () =>
      checkLooks((registered, now, look) => {
        const row = look()
        return inspect(registered, now, () => row)
      }),
    /looked without access/
  )
  fails(
    () =>
      checkLooks((registered, now, look) =>
        inspect(registered, now, () => {
          const row = look()
          return row === 'broken' ? null : row
        })
      ),
    /read a broken store as empty/
  )
  fails(
    () => checkLooks((registered, now, look) => inspect(registered, now === 86_400 ? 86_399 : now, look)),
    /trusted an old or missing receipt/
  )
  fails(
    () => checkLooks((registered, now, look) => inspect(registered, now + 1, look)),
    /lost an admission|trusted an old or missing receipt/
  )
  fails(
    () => checkLooks((registered, now, look) => inspect(registered, Math.max(now, 86_400), look)),
    /lost an admission|trusted an old or missing receipt/
  )
  // Taking an unclear error, or a planned retry, as a failure.
  for (const stage of ['error', 'retry', 'queued'])
    fails(
      () =>
        checkLooks((registered, now, look) =>
          inspect(registered, now, () => {
            const row = look()
            return row && row !== 'broken' && row.stage === stage ? { ...row, stage: 'rejected' } : row
          })
        ),
      /made up a provider answer/
    )
  fails(
    () =>
      checkLooks((registered, now, look) => {
        const found = inspect(registered, now, look)
        return typeof found === 'object' ? { admission: found.admission, provider: found.provider } : found
      }),
    /wrong hint/
  )
  const weaker: [Partial<Rules>, RegExp][] = [
    // Sending again because the receipt is missing, unknown or old.
    [{ maySubmit: world => world.row === null }, /sent again without an answer/],
    [{ maySubmit: () => true }, /sent again without an answer/],
    [
      {
        maySubmit: world => !world.intent || world.row === 'error',
        reserve: world => world.registered && (world.row === null || world.row === 'error')
      },
      /sent again without an answer/
    ],
    [{ reserve: world => world.row === null && !world.old }, /sent to a device that was removed/],
    // Calling the provider for each copy, and for a copy that outlived its row.
    [{ reserve: world => world.registered && !world.old }, /called the provider twice/],
    [{ reserve: world => world.registered && world.row === null }, /took a copy that is too old|called the provider twice/],
    [{ reserve: world => rules.reserve(world) && world.inFlight === 0 }, /lost both copies/],
    // Reading the receipt of the other device, and saying that admission is delivery.
    [{ look: world => ({ stage: world.other, sentAt: world.old ? 0 : day }) }, /claimed an answer that never came/],
    [
      {
        inspect: (registered, now, look) => {
          const found = inspect(registered, now, look)
          return typeof found === 'object' && found.admission === 'accepted' ? { ...found, provider: 'accepted' } : found
        }
      },
      /claimed an answer that never came/
    ],
    [{ inspect: (_registered, now, look) => inspect(true, now, look) }, /answered someone without a registration/],
    [{ maySubmit: () => false }, /refused the first submission/]
  ]
  for (const [part, reason] of weaker) fails(() => explore({ ...rules, ...part }), reason)
  // The unchanged rules pass in the same kind of wrapper.
  assert.equal(
    checkLooks((registered, now, look) => inspect(registered, now, () => look())),
    288
  )
  assert.equal(
    explore({
      maySubmit: world => rules.maySubmit({ ...world }),
      reserve: world => rules.reserve({ ...world }),
      look: world => rules.look({ ...world }),
      inspect: (registered, now, look) => inspect(registered, now, look)
    }),
    64
  )
})
