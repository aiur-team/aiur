// The project list, Build and the board come from the installed packages. Grants, delays and answers are simulated here.
import { mountBuildProjects, type BuildProjects, type ProjectBuild, type ProjectChoice } from '../../src/build-projects.ts'
import type { BuildHost } from '../../src/build.ts'
import { buildList } from '../../src/build-list.ts'
import { buildTimeline } from '../../src/build-timeline.ts'
import { ticketPanel } from '../../src/build-ticket.ts'
import type { Snapshot } from '../../../ticket-details/src/controller.ts'

/** @internal One synthetic project, projected before the page opens. */
export type Frame = { binding: BuildHost['binding'], stamp: NonNullable<ReturnType<BuildHost['current']>>,
  answers: NonNullable<ReturnType<BuildHost['read']>>[], details: Snapshot[], now: number }

/** @internal A Ticket contribution is separate from the chooser and brings its own grants. Without one, details are read only. */
export type Contribution = {
  offered?: string[] | null
  ticket?(frame: Frame, target: Readonly<ProjectChoice>, session: AbortSignal): BuildHost['ticket']
  granted?(held: readonly ProjectChoice[]): void
}
const labels = ['North','South']

function choice(frame: Frame, name: string, label?: string): ProjectChoice {
  const { project,repository,instance,grant,grantRevision } = frame.binding
  return { project,repository,instance,grant,grantRevision,name,label }
}
/** @internal Mount the installed chooser over simulated access. */
export function projectHost(frames: Frame[], { offered = labels, ticket, granted }: Contribution = {}) {
  const [first] = frames
  const life = new AbortController()
  const offer = (names: string[] | null) => names && frames.map((frame,index) => choice(frame,'Radar',labels[index])).filter(row => names.includes(row.label!))
  let projects = offer(offered)
  let wait: Promise<void> | undefined, epoch = 0
  const counts = { opened:0,ended:0,late:0,details:0 }

  function build(target: Readonly<ProjectChoice>, signal: AbortSignal): ProjectBuild | null {
    const frame = frames.find(item => item.binding.repository === target.repository)
    if (!frame) return null
    const { grant,grantRevision } = target
    // A late opening still answers, and the chooser discards it. It gets no contribution, so it cannot create an owner.
    const held = !signal.aborted && projects?.some(row =>
      row.repository === target.repository && row.grant === grant && row.grantRevision === grantRevision)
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
      ticket:(held ? ticket?.(frame,target,life.signal) : undefined) ?? ticketPanel({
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

  // A revision is never used twice, so an ended grant cannot come back.
  let issued = 0
  const renew = (row: ProjectChoice) => ({ ...row,grantRevision:row.grantRevision + '-' + ++issued })
  // The only way to change access. The contribution hears of it before the page does.
  const access = (rows: ProjectChoice[] | null, tell = true) => {
    projects = rows
    granted?.(rows ?? [])
    return tell && mounted.refresh()
  }

  // Simulated input for the browser check. A product host changes its own list and calls refresh.
  return {
    counts, refresh:mounted.refresh, dispose:mounted.dispose,
    end:() => life.abort(),
    delay() {
      const held = Promise.withResolvers<void>()
      wait = held.promise
      Object.assign(window,{ release() { wait = undefined; held.resolve() } })
    },
    // Without a refresh, only the check after an answer can notice the change.
    keep:(names: string[] | null, tell = true) =>
      access(names && offer(names)!.map(row => projects?.find(held => held.repository === row.repository) ?? renew(row)),tell),
    rotate:(label: string, tell = true) => access(projects!.map(row => row.label === label ? renew(row) : row),tell),
    // Another name is not another grant.
    names:(rows: [string,string?][]) => access(projects!.map(row => {
      const [name,label] = rows[frames.findIndex(frame => frame.binding.repository === row.repository)]
      return { ...row,name,label }
    })),
  }
}

// The read-only page runs this file by itself. Another page brings its own data and calls projectHost.
const data = document.querySelector('#frames')
if (data) {
  data.remove()
  Object.assign(window,{ sample:projectHost(JSON.parse(data.textContent!)) })
}
