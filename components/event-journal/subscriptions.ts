import type { DatabaseSync } from 'node:sqlite'
import type { Claim, WatchHost, openWatches } from './watches.ts'
import { addition, declaration, empty, listing, named, receiptReply, removal, type Reply } from './subscriptionValues.ts'

type Scope = { project: string, actor: string | object, grant: string | object, run: string, attempt: string }
type Host<S> = Pick<WatchHost,'allowed'|'initial'> & {
  journal: DatabaseSync | 'liveOnly' | undefined
  worker: Claim
  /** Authenticate the caller and the entire assignment, synchronously through commit. */
  current(caller: S, worker: Claim): boolean
}
type Store = ReturnType<typeof openWatches>
type Identity = Pick<ReturnType<typeof declaration>,'owner'|'operation'|'major'|'cli'>

const branch = { source:'repo', topic:'branch', ref:'refs/heads/library' }
const receipt = { id:'w7', revision:2 }

/** Install only the selected watch commands. Reading help opens no journal and grants no access. */
export const subscriptions = {
  list: {
    ...declaration('list','Show required and optional watches, their sources and gaps.',''),
    examples:[{ input:{}, result:{ claim:1,version:1,complete:true,watches:[
      { ...branch,...receipt,optional:true,gap:true,required:[{reason:'upstream',via:'12'}] },
      { source:'repo',topic:'issues',ref:'issue/7',id:'w8',revision:1,optional:false,gap:true,
        required:[{reason:'ticket',via:'7'}] },
    ] } }],
  },
  add: {
    ...declaration('add','Follow a branch, ticket or PR for this attempt.',
      ' --source repo --topic branch --ref refs/heads/library --key s7'),
    examples:[{ input:{ ...branch,key:'s7' },result:receipt }],
  },
  remove: {
    ...declaration('remove','Remove an optional watch while preserving required subscriptions.',
      ' --id w7 --expected-revision 2 --key s8'),
    examples:[{ input:{ id:'w7','expected-revision':2,key:'s8' },result:{ id:'w7',revision:3 } }],
  },
} as const

function visible(store: Store) {
  const result = store.list()
  if (typeof result === 'string') return result
  const watches = result.watches.map(({ cursor,...entry }) => cursor ? { ...entry,cursor } : entry)
  return { ...result,watches }
}

const identified = (v: unknown) => named(v) || typeof v === 'object' && v !== null

/**
 * Bind the selected subscription commands to one authenticated attempt.
 * @param scope - Trusted caller shared by CLI and SDK. Rebind for a new claim, grant or run.
 * @param host - The existing journal, bound before pickup, and its authoritative permissions.
 * @returns Readers and editors. Replay edits with the original key. A receipt names a saved
 * change. Read the list for current membership. A missing cursor requires a source refresh.
 */
export function bindSubscriptions<S extends Scope>(scope: S, host: Host<S>) {
  const { project,actor,grant,run,attempt } = scope
  const { journal } = host
  const worker = Object.freeze({ ...host.worker })

  function bound(caller: S) {
    return caller === scope && identified(actor) && identified(grant) && named(run) && named(attempt) &&
      caller.actor === actor && caller.grant === grant && caller.run === run && caller.attempt === attempt &&
      caller.project === project && project === worker.project && attempt === worker.attempt && host.journal === journal
  }

  function bind<I,O extends object>(command: Identity, parseIn: (x:unknown)=>I, parseOut: (x:unknown)=>Reply<O>,
    execute: (store:Store,input:I)=>O | Extract<Reply<O>,{ok:false}>['code']) {
    const { owner,operation,major,cli } = command
    const identity = { owner,operation,major }
    return { ...identity, entryRef:cli.entryRef, async load() {
      const { openWatches } = await import('./watches.ts')
      const { claim,same } = await import('./watchBook.ts')

      function invoke(value: unknown, caller: S): Reply<O> {
        let input: I
        try { input=parseIn(value) } catch { return {ok:false,code:'invalid'} }
        const current = (assignment: Claim) => bound(caller) && same(host.worker,assignment) &&
          host.current(caller,assignment) === true && same(host.worker,assignment) && bound(caller)
        try {
          if (!current(claim(worker))) return {ok:false,code:'denied'}
          if (journal === 'liveOnly') return {ok:false,code:'liveOnly'}
          if (!journal) return {ok:false,code:'unavailable'}
          const store = openWatches(journal,worker,{
            current, allowed:(...args)=>host.allowed(...args), initial:(...args)=>host.initial(...args),
            acknowledged:()=>false,
          })
          const result=execute(store,input)
          if (typeof result === 'string') return {ok:false,code:result}
          return {ok:true,value:result}
        } catch { return {ok:false,code:'unavailable'} }
      }
      return { ...identity,id:operation,parseIn,parseOut,invoke }
    } }
  }

  return {
    list:bind(subscriptions.list,empty,listing,visible),
    add:bind(subscriptions.add,addition,receiptReply,(store,{key,...address})=>store.add(address,key)),
    remove:bind(subscriptions.remove,removal,receiptReply,(store,input)=>
      store.remove(input.id,input['expected-revision'],input.key)),
  }
}
