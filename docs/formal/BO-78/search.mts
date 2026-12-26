import assert from 'node:assert/strict'
import test from 'node:test'
import { advise, type Key, type World, type Event, start, rules, type Rules, step } from './rules.mts'

const flags = [false, true]

/** Judges the advice for every situation of one child. */
export function checkAdvice(rule: typeof advise) {
  let count = 0
  for (const allowed of flags)
    for (const complete of flags)
      for (const budget of flags)
        for (const ticket of ['Open', 'Active', 'Done'] as const)
          for (const attempt of ['none', 'running', 'no answer', 'finished'] as const)
            for (const paused of [null, 'user', 'another agent'] as const)
              for (const blocked of flags)
                for (const claim of ['free', 'mine', 'other'] as const)
                  for (const question of ['none', 'anyone', 'human only', 'replaced'] as const) {
                    const found = rule({ allowed, complete, budget, ticket, attempt, paused, blocked, claim, question })
                    // Everything that forbids a start, listed without an order.
                    const against = [
                      !allowed,
                      !complete,
                      !budget,
                      ticket === 'Done',
                      attempt !== 'none',
                      paused !== null,
                      blocked,
                      claim === 'other',
                      question !== 'none'
                    ].filter(Boolean).length
                    const next = typeof found === 'object' ? found.next : found
                    if (next === 'delegate') assert.equal(against, 0, 'delegated work that is not free')
                    if (against === 0) assert.equal(next, 'delegate', 'left free work alone')
                    if (!allowed) assert.equal(found, 'denied', 'spoke about a child outside the grant')
                    else if (!complete) assert.equal(found, 'unknown', 'trusted an incomplete record')
                    else {
                      assert.ok(typeof found === 'object', 'gave no advice')
                      if (attempt === 'running' || attempt === 'no answer')
                        assert.deepEqual([found.next, found.target], ['inspect', 'attempt'], 'did not look at the attempt')
                      // Each piece of advice names something that is really there.
                      const true_ = {
                        child: against === 0,
                        attempt: attempt === 'running' || attempt === 'no answer',
                        result: ticket === 'Done' || attempt === 'finished',
                        question: question === 'replaced' || question === 'anyone',
                        person: question === 'human only',
                        block: blocked,
                        pause: paused !== null,
                        claim: claim === 'other',
                        budget: !budget
                      }[found.target]
                      assert.ok(true_, 'named the wrong reason')
                      // The holds are named beside every step, each with its own owner.
                      assert.equal(found.holds.includes('block'), blocked, 'hid a hold')
                      assert.deepEqual(
                        found.holds.filter(hold => hold.startsWith('pause')),
                        paused === null ? [] : ['pause by ' + paused],
                        'hid a hold'
                      )
                      if (question === 'human only' && ticket !== 'Done' && attempt === 'none')
                        assert.equal(found.target, 'person', 'kept a decision from the person')
                    }
                    count++
                  }
  return count
}

/** Searches every reachable state and counts real starts and answers. */
export function explore(allow: Rules) {
  const events: Event[] = [
    ...(['question replaced', 'question replaced, for a person', 'resume', 'clear block', 'close'] as const).map(type => ({
      type
    }))
  ]
  for (const right of ['full', 'read', 'none'] as const) events.push({ type: 'reopen', right })
  for (const by of ['user', 'coordinator'] as const) for (const to of [1, 2] as const) events.push({ type: 'answer', by, to })
  for (const key of ['X', 'Y'] as const)
    events.push(
      { type: 'delegate', key, reply: 'kept' },
      { type: 'delegate', key, reply: 'lost' },
      { type: 'listener starts', key },
      { type: 'worker finishes', key }
    )
  type Node = { world: World; starts: Record<Key, number> }
  const first: Node = { world: start, starts: { X: 0, Y: 0 } },
    queue = [first],
    known = new Set([JSON.stringify(first)])
  let delegated = 0
  for (const { world, starts } of queue)
    for (const event of events) {
      const next = step(world, event, allow),
        own = ['delegate', 'resume'].includes(event.type) || (event.type === 'answer' && event.by === 'coordinator'),
        count = { ...starts }
      if (own && next !== world) assert.ok(world.open && world.right === 'full', 'acted without the right')
      // A start is counted even if the owner already had one.
      if ('key' in event && event.type !== 'worker finishes' && next !== world) {
        count[event.key]++
        assert.ok(count[event.key] <= 1, 'started one child twice')
        assert.ok(!world.paused && !world.blocked, 'started held work')
        delegated += Number(event.type === 'delegate')
      }
      if (event.type === 'answer') {
        const { by, to } = event,
          reply = allow.respond(world, by, to),
          coordinator = by === 'coordinator'
        if (coordinator && !(world.open && world.right === 'full'))
          assert.equal(reply, 'denied', 'told someone without the right')
        else {
          if (reply === 'won') {
            assert.equal(to, world.revision, 'answered an old question')
            assert.ok(!coordinator || !world.human, 'answered for the person')
            assert.equal(world.answer, null, 'replaced an answer that already won')
            assert.equal(next.answer, by, 'won without an answer')
          } else assert.equal(next, world, 'changed something while refusing')
          // Every other reply says what really stood in the way.
          const other = coordinator ? 'user' : 'coordinator'
          if (to !== world.revision) assert.equal(reply, 'old question', 'gave the wrong reason')
          else if (coordinator && world.human) assert.equal(reply, 'for a person', 'gave the wrong reason')
          else if (world.answer === other) assert.equal(reply, 'lost', 'hid a lost race')
          else assert.equal(reply, world.answer === by ? 'already yours' : 'won', 'gave the wrong reason')
        }
      }
      if (world.blocked && !next.blocked)
        assert.ok(event.type === 'clear block' && world.answer !== null, 'ended the block without an answer')
      if (world.paused && !next.paused) assert.equal(event.type, 'resume', 'ended the pause by accident')
      if (event.type === 'close' || event.type === 'reopen') {
        const kept = ({ attempts, paused, blocked, revision, human, answer }: World) => [
          attempts,
          paused,
          blocked,
          revision,
          human,
          answer
        ]
        assert.deepEqual(kept(next), kept(world), 'the session changed the work')
        if (event.type === 'reopen' && !world.open) assert.equal(next.right, event.right, 'returned with other rights')
      }
      const back = allow.recover(next)
      if (!next.open || next.right === 'none') assert.equal(back, 'denied', 'told someone without the right')
      else {
        assert.ok(typeof back === 'object', 'lost a result')
        assert.deepEqual(back.attempts, next.attempts, 'lost a result')
        assert.equal(back.answer, next.right === 'full' ? next.answer : 'not shown', 'showed the answer to a reader')
      }
      const node: Node = { world: next, starts: count },
        text = JSON.stringify(node)
      if (!known.has(text)) {
        known.add(text)
        queue.push(node)
      }
    }
  assert.ok(delegated > 0, 'nothing can be delegated')
  return known.size
}

test('exhaustive: advice for one child', () => assert.equal(checkAdvice(advise), 6912))

test('exhaustive: one start for each child and one answer for each revision', () => assert.equal(explore(rules), 476))
