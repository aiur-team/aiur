// The project list, Build and the board come from the installed packages. Grants, delays and answers are simulated here.
import { mountBuildProjects, type BuildProjects, type ProjectBuild, type ProjectChoice } from '../../src/build-projects.ts'
import type { BuildHost } from '../../src/build.ts'
import { buildList } from '../../src/build-list.ts'
import { buildTimeline } from '../../src/build-timeline.ts'
import { ticketPanel } from '../../src/build-ticket.ts'
import type { Snapshot } from '../../../ticket-details/src/controller.ts'

type Frame = { binding: BuildHost['binding'], stamp: NonNullable<ReturnType<BuildHost['current']>>,
  answers: NonNullable<ReturnType<BuildHost['read']>>[], details: Snapshot[], now: number }

const data = document.querySelector('#frames')!
const frames: Frame[] = JSON.parse(data.textContent!)
data.remove()
const [first] = frames

function choice(frame: Frame, name: string, label?: string): ProjectChoice {
  const { project,repository,instance,grant,grantRevision } = frame.binding
  return { project,repository,instance,grant,grantRevision,name,label }
}
const life = new AbortController()
let projects: ProjectChoice[] | null = frames.map((frame,index) => choice(frame,'Radar',['North','South'][index]))
let wait: Promise<void> | undefined, epoch = 0
const counts = { opened:0,ended:0,late:0,details:0 }

function build(target: Readonly<ProjectChoice>, signal: AbortSignal): ProjectBuild | null {
  const frame = frames.find(item => item.binding.repository === target.repository)
  if (!frame) return null
  const { grant,grantRevision } = target
  const binding = { ...frame.binding,grant,grantRevision,epoch:'opening-' + ++epoch }, stamp = { ...frame.stamp,...binding }
  return {
    path:'/build', binding, signal, now:() => frame.now, current:() => signal.aborted ? null : stamp,
    read(filter) {
      const answer = frame.answers.find(({ result }) => result.kind === 'ready' &&
        Object.keys(result.state.scope).length === Object.keys(filter).length &&
        Object.entries(filter).every(([key,value]) => result.state.scope[key as keyof typeof filter] === value))
      return answer?.result.kind === 'ready' ? { stamp,result:{ ...answer.result,epoch:binding.epoch } } : null
    },
    views:{ List:buildList(), Timeline:buildTimeline() },
    ticket:ticketPanel({
      async read(key) {
        counts.details++
        await wait
        return frame.details.find(item => item.key.ticket === key.ticket) ?? { status:'missing' }
      },
      earlier:async () => ({ status:'unavailable' }),
      subscribe:() => () => {},
    },() => frame.now),
  }
}

const host: BuildProjects = {
  viewer:{ actor:first.binding.actor,account:first.binding.account }, signal:life.signal, now:() => first.now,
  theme:matchMedia('(prefers-color-scheme: light)').matches ? 'light' : 'dark',
  list:() => projects && { ...host.viewer,expiresAtMs:first.now + 60_000,projects },
  async open(target,signal) {
    counts.opened++
    signal.addEventListener('abort',() => counts.ended++,{ once:true })
    await wait
    if (signal.aborted) counts.late++
    return build(target,signal)
  },
}
const mounted = mountBuildProjects(document.querySelector<HTMLElement>('#host')!,host)
if (mounted === 'invalidRoute') throw Error('Projects unavailable')

// Simulated input for the browser check. A product host changes its own list and calls refresh.
Object.assign(window,{ sample:{
  counts, refresh:mounted.refresh, dispose:mounted.dispose,
  end:() => life.abort(),
  delay() {
    const held = Promise.withResolvers<void>()
    wait = held.promise
    Object.assign(window,{ release() { wait = undefined; held.resolve() } })
  },
  // Without a refresh, only the check after an answer can notice the change.
  keep(names: string[] | null, tell = true) {
    projects = names && frames.map((frame,index) => choice(frame,'Radar',['North','South'][index])).filter(row => names.includes(row.label!))
    return tell && mounted.refresh()
  },
  rotate(label: string) {
    projects = projects!.map(row => row.label === label ? { ...row,grantRevision:row.grantRevision + '+' } : row)
    return mounted.refresh()
  },
  names(rows: [string,string?][]) {
    projects = frames.map((frame,index) => choice(frame,...rows[index]))
    return mounted.refresh()
  },
} })
