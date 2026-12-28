// A sample coordinator for the offline demo. Nothing leaves this page and no worker reads a message.
import { buildExecutor, type ExecutorEntry } from '../../src/build-executor.ts'
import type { BuildStamp } from '../../src/build.ts'
import type { DraftKey, SendReply } from '../../../conversation-widget/src/bind.ts'

type Frame = { stamp:BuildStamp, now:number, progress:number }
const attempt = 'demo-session', thread = 'demo-executor'
const identity = ({draftId,version}:DraftKey) => JSON.stringify([draftId,version])

/** @internal The next update reports queued messages as delivered. Sending alone never does. */
export function operatorExecutor(frame:() => Frame, signal:AbortSignal, changed:() => void) {
  const first = frame()
  const receipts = new Map<string,SendReply>()
  const messages:{ id:string, atMs:number, text:string }[] = []
  let pending = 0
  signal.addEventListener('abort',() => {
    clearTimeout(pending)
    receipts.clear()
    messages.length = 0
  },{once:true})
  const line = (id:string, text:string, ago:number, by:string|null=attempt):ExecutorEntry => ({id,text,attempt:by,atMs:first.now-ago})

  return buildExecutor({
    read(stamp) {
      const { now,progress,stamp:held } = frame()
      if (signal.aborted || stamp.project!==first.stamp.project || stamp.grant!==first.stamp.grant) return null
      const later = now!==first.now || progress!==first.progress
      return {
        stamp:held,expiresAtMs:held.expiresAtMs,observedAtMs:now,thread,attempt,writable:true,gap:false,
        state:later?'idle':'working',activity:later?'Waiting for the radar choice':'Checking the radar layout',
        entries:[
          line('sample','Sample conversation · Delivery is simulated on this page',9000,null),
          line('plan','The flight deck comes first. The radar needs your choice before review.',6000),
          line('progress','The designer is at 42%. I am checking the layout on a narrow screen.',3000),
          ...(later?[line('next','The designer reached '+progress+'%.',0)]:[]),
          ...messages.map(message=>({...message,attempt,delivery:later?'delivered' as const:'queued' as const})),
        ],
      }
    },
    async send(stamp,message,request) {
      if (signal.aborted || request.aborted || stamp.generation!==frame().stamp.generation ||
        message.scope.thread!==thread || message.scope.attempt!==attempt) return {status:'denied'}
      const prior = receipts.get(identity(message))
      if (prior) return prior
      const messageId = 'operator-'+messages.length
      messages.push({id:messageId,atMs:frame().now,text:message.text})
      const reply = {status:'accepted' as const,messageId,draftId:message.draftId,version:message.version}
      receipts.set(identity(message),reply)
      clearTimeout(pending)
      pending = window.setTimeout(changed,0)
      return reply
    },
    async lookup(_stamp,key,request) {
      return !signal.aborted && !request.aborted && receipts.get(identity(key)) || {status:'uncertain'}
    },
  })
}
