import { mountBuild, type BuildHost } from '../../src/build.ts'
import { buildList } from '../../src/build-list.ts'
import { buildPriority, type PriorityClient } from '../../src/build-priority.ts'

type Frame = ReturnType<Awaited<ReturnType<typeof import('./priority-fixture.mts').priorityFixture>>['frame']>
type Move = NonNullable<PriorityClient['move']>
declare const submit: (input: Parameters<Move>[0]) => Promise<{ outcome: Awaited<ReturnType<Move>>, fresh: Frame }>

function attach(initial: Frame, theme: 'dark'|'light', install: boolean) {
  let frame = initial, incoming: Frame | undefined
  const scope = new AbortController()
  const priority = buildPriority({
    read: () => frame.priority,
    async move(input,signal) {
      const { outcome,fresh } = await submit(input)
      if (!signal.aborted) incoming = fresh
      return outcome
    },
    refresh() {
      if (!incoming) throw Error('No fresh projection')
      frame = incoming
      incoming = undefined
    },
  })
  const host: BuildHost = {
    path:'/build', binding:initial.binding, theme, signal:scope.signal, view:'List',
    now: () => frame.now, current: () => frame.stamp,
    read: filter => frame.answers.find(({result}) =>
      Object.keys(filter).length === Object.keys(result.state.scope).length &&
      Object.entries(filter).every(([k,v])=>result.state.scope[k as keyof typeof filter]===v)) ?? null,
    views: { List:buildList(undefined,install ? priority : undefined) },
  }
  const mounted = mountBuild(document.querySelector<HTMLElement>('#host')!,host)
  if (mounted === 'invalidRoute') throw Error('Cannot mount Build')
  Object.assign(window,{
    stop:() => scope.abort(),
    replace:(fresh: Frame) => { frame = fresh; mounted.refresh() },
    expire:() => { frame.now = frame.stamp.expiresAtMs },
  })
}
Object.assign(window,{attach})
