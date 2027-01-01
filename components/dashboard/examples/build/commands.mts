import { inbox } from '../../../attention-inbox/src/inbox.ts'
import { request, type Authority } from '../../../request/request-service/open.ts'
import type { BuildStamp } from '../../src/build.ts'

type Source = { stamp: BuildStamp, authority: Authority, limit: number }

/**
 * Prepare a Commands notice on the host, once per authorized project snapshot.
 * Bind the authority to the exact account, repository and project in the stamp. Give it that `project` to count whole reviews too.
 * Without one, any whole review leaves the count unknown.
 * Keep every question, receipt and identity other than the viewer on the owner side.
 */
export function commandNotice(source?: Source) {
  if (!source) return null
  try {
    const { authority,limit } = source
    const stamp = { ...source.stamp }
    const result = authority.transact('request:read', (project,actor,nowMs,signer) => {
      if (signer?.kind !== 'user' || signer.id !== actor || actor !== stamp.actor ||
          nowMs >= stamp.expiresAtMs) return null
      const { project: owner } = authority
      if (owner !== undefined && owner !== stamp.project) return null

      // All reads see the same owner transaction. No per-request trips to the store.
      const held: Authority = {
        ...(owner !== undefined && { project: owner }),
        transact: (permission,read) => permission === 'request:read'
          ? read(project,actor,nowMs,signer) : 'forbidden',
      }
      const page = request.list(held,{unresolved:true,limit})
      if (typeof page === 'string' || !page.coverage.complete || page.next !== undefined) return null
      const cases = inbox({projects:[stamp.project],sources:['requests'],nowMs,limit},{
        requests: project => ({ complete:true,items:page.items.map(item=>({
          project, source:'requests', object:item.request_id, revision:item.revision, open:true, createdMs:item.createdMs,
        })) }),
      })
      if (cases === 'denied' || cases.gaps.length || cases.rows.length !== page.items.length) return null
      let count = 0
      for (const {link} of cases.rows) {
        const current = request.read(held,link.object)
        if (typeof current === 'string' || current.command || current.revision !== link.revision ||
            current.request_id !== link.object) return null
        if (!current.responder.user?.trim()) return null
        if (current.responder.user !== actor) continue
        // A second permitted responder does not establish the current human route.
        if (current.responder.executor !== undefined) return null
        count++
      }
      return { stamp,recipient:actor,complete:true,count }
    })
    return typeof result === 'string' ? null : result
  } catch { return null }
}
