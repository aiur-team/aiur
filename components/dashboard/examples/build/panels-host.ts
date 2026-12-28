import { mountBuild, type BuildHost } from '../../src/build.ts'
import { buildFleet, type FleetSample } from '../../src/build-fleet.ts'
import { buildUsage, type UsageSample } from '../../src/build-usage.ts'

type Host = BuildHost
type Runs = NonNullable<Parameters<typeof buildFleet>[1]>
type Frame = {
  now: number, stamp: NonNullable<ReturnType<Host['current']>>, binding: Host['binding']
  answers: NonNullable<ReturnType<Host['read']>>[]
  assigned: NonNullable<ReturnType<Runs['pin']>>, evidence: NonNullable<ReturnType<Runs['read']>>
  fleet: FleetSample, usage: UsageSample
}

function start(frames: Frame[], theme: Host['theme']) {
  let frame = structuredClone(frames[0]), current: Host['current'] = () => frame.stamp
  const calls = { commands: 0, fleet: 0, usage: 0, aborts: 0, opened: [] as string[] }
  const life = new AbortController()
  let hold: PromiseWithResolvers<void> | undefined
  const saved = async <T>(value: T, signal: AbortSignal) => {
    signal.addEventListener('abort', () => calls.aborts++, { once: true })
    if (hold) await hold.promise
    return value
  }
  const panels = buildFleet((_, signal) => {
    calls.fleet++
    return saved(frame.fleet, signal)
  }, {
    pin: key => key.id === frame.assigned.ticket ? frame.assigned : null,
    read: () => frame.evidence,
  })
  const usage = buildUsage((_, signal) => {
    calls.usage++
    return saved(frame.usage, signal)
  })
  const mounted = mountBuild(document.querySelector('#host')!, {
    path: '/build', theme, signal: life.signal, binding: frame.binding,
    links: { Commands() { calls.commands++ } },
    get commands() {
      return { stamp:frame.stamp, recipient:frame.stamp.actor, count:2, complete:true }
    },
    now: () => frame.now, current: () => current(), panels: { ...panels, usage },
    read: filter => frame.answers.find(({ result }) => result.kind === 'ready' &&
      JSON.stringify(result.state.scope) === JSON.stringify(filter)) ?? null,
    ticket: ({ key, close }) => { calls.opened.push(key.ticket + '/' + key.generation); close() },
  })
  if (mounted === 'invalidRoute') throw Error(mounted)
  return {
    calls, dispose: () => life.abort(), lose: () => { current = () => null },
    hold: () => { hold = Promise.withResolvers<void>() },
    release: () => { hold?.resolve(); hold = undefined },
    show(index = 0, changes = {}) {
      frame = structuredClone(frames[index])
      Object.assign(frame, changes)
      return mounted.refresh()
    },
    old() {
      const el = document.querySelector<HTMLElement>('.bd-fleet .bd-card')!
      return () => el.click()
    },
    expire() { frame.now = frame.stamp.expiresAtMs },
  }
}

Object.assign(window, { start })
