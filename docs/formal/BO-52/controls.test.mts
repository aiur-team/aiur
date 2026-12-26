import assert from 'node:assert/strict'
import test from 'node:test'
import { find, open, type Pane, parts, attach, rules, type Rules } from './rules.mts'
import { checkSearch, checkOpen, checkPanes, explore } from './search.test.mts'

test('negative control: each check catches a real weaker rule, for the expected reason', () => {
  const fails = (work: () => unknown, message: RegExp) => assert.throws(work, { name: 'AssertionError', message })
  // Searching for the number, for a part of the line, and taking the first of two.
  fails(
    () =>
      checkSearch((rows, wanted) => {
        const index = rows.findIndex(row => wanted.endsWith('/' + row.ticket))
        return index < 0 ? 'not found' : index
      }),
    /opened another ticket/
  )
  fails(
    () =>
      checkSearch((rows, wanted) => {
        const index = rows.findIndex(row => `${row.repository}/${row.ticket}`.includes(wanted))
        return index < 0 ? 'not found' : index
      }),
    /opened another ticket/
  )
  // Trusting the pager to report a missing file.
  fails(
    () => checkOpen((file, viewer) => open({ ...file, there: true, readable: true }, viewer)),
    /started a viewer without a file/
  )
  fails(
    () => checkOpen((file, viewer) => open({ ...file, access: true }, viewer)),
    /opened a plan without access|spoke about a plan without access/
  )
  fails(() => checkOpen((file, viewer) => open(file, viewer === 'built in' ? 'none' : viewer)), /refused a readable plan/)
  for (const part of parts)
    fails(
      () =>
        checkPanes((wanted, panes) =>
          attach(
            wanted,
            panes.map(item => ({ ...item, [part]: wanted[part] }))
          )
        ),
      /showed another pane|wrong answer about a pane/
    )
  fails(() => checkPanes((wanted, panes) => attach(wanted, panes.slice(-1))), /chose between two panes/)
  fails(
    () =>
      checkPanes((wanted, panes) =>
        attach(
          wanted,
          panes.map(item => ({ ...item, state: 'awake' }))
        )
      ),
    /showed a sleeping worker/
  )
  fails(
    () =>
      checkPanes((wanted, panes) =>
        attach(
          wanted,
          panes.map(item => ({ ...item, mode: 'read-only' }))
        )
      ),
    /showed a view that can change something/
  )
  const see = (change: Partial<Pane>): Partial<Rules> => ({
    attach: (wanted, panes) =>
      attach(
        wanted,
        panes.map(item => ({ ...item, ...change }))
      )
  })
  const weaker: [Partial<Rules>, RegExp][] = [
    [see({ mode: 'read-only' }), /looking changed a worker/],
    [see({ state: 'awake' }), /looking changed a worker|opened a view of a sleeper/],
    [see({ worker: 1 }), /showed the worker of someone else/],
    [{ attach: (wanted, panes) => attach({ ...wanted, account: 'A' }, panes) }, /showed the worker of someone else/],
    // Closing the viewer together with the worker, or losing the row.
    [{ leave: world => ({ ...world, view: 'saved', state: 'gone' }) }, /the viewer changed the work/],
    [{ leave: world => ({ ...world, view: 'saved', marks: { A: null, B: null } }) }, /lost the marked row/],
    // One mark for everyone, and a mark that outlives the access.
    [{ mark: world => world.marks.A }, /showed the mark of another account/],
    [{ mark: world => rules.mark({ ...world, readable: true }) }, /showed the mark of another account/],
    [{ maySend: world => rules.maySend({ ...world, intent: world.told }) }, /sent one Command twice/],
    [{ maySend: world => rules.maySend({ ...world, account: 'A' }) }, /another account sent the Command/],
    [{ mayLookUp: world => rules.mayLookUp({ ...world, account: 'A' }) }, /told another account/],
    [{ attach: () => 'stay' }, /nothing can be shown/]
  ]
  for (const [part, reason] of weaker) fails(() => explore({ ...rules, ...part }), reason)
  // The unchanged rules pass in the same kind of wrapper.
  assert.deepEqual(
    [
      checkSearch((rows, wanted) => find([...rows], wanted)),
      checkOpen((file, viewer) => open({ ...file }, viewer)),
      checkPanes((wanted, panes) => attach({ ...wanted }, [...panes]))
    ],
    [625, 24, 1161]
  )
  assert.equal(
    explore({
      ...rules,
      ...see({}),
      leave: world => rules.leave({ ...world }),
      mark: world => rules.mark({ ...world }),
      maySend: world => rules.maySend({ ...world }),
      mayLookUp: world => rules.mayLookUp({ ...world })
    }),
    186
  )
})
