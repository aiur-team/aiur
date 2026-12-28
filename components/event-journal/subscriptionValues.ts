import type { Position, Target, WatchReport } from './watches.ts'

type Reason = Pick<WatchReport['required'][number], 'reason' | 'via'>
type Receipt = { id: string, revision: number }
type Watch = Target & Receipt & { required: Reason[], optional: boolean, gap: boolean, cursor?: Position }
type Listing = { claim: number, version: number, complete: boolean, watches: Watch[] }
const errors = ['invalid','denied','stale','conflict','required','unavailable','liveOnly','gap'] as const
type ErrorCode = typeof errors[number]
/** One declared subscription result or a refusal suitable for the calling adapter. */
export type Reply<T> = { ok: true, value: T } | { ok: false, code: ErrorCode }

function fields(properties: Record<string, object>, required = Object.keys(properties)) {
  return { type: 'object', properties, required, additionalProperties: false }
}

const text = { type:'string' }, flag = { type:'boolean' }, integer = { type:'integer' }
const address = { source:text, topic:text, ref:text }
const receipt = { id:text, revision:integer }
const cursor = fields({ streamGeneration:text, sequence:integer })
const required = { type:'array', items:fields({ reason:text, via:text }) }
const watch = { ...address, ...receipt, optional:flag, gap:flag, required }
const watches = { type:'array', items:fields({ ...watch, cursor },Object.keys(watch)) }

/** @internal Wire contract shared by the selected commands. */
export function declaration(operation: 'list'|'add'|'remove', help: string, example: string) {
  const options: Record<string,object> = operation === 'list' ? {} : operation === 'add'
    ? { ...address, key:text } : { id:text, 'expected-revision':integer, key:text }
  return {
    owner:'event-journal', operation:'subscription.' + operation, major:1, errorCodes:errors,
    effect:operation === 'list' ? 'read' : 'change', inputSchema:fields(options),
    resultSchema:operation === 'list' ? fields({ claim:integer,version:integer,complete:flag,watches }) : fields(receipt),
    cli:{ path:['subscription',operation], options, entryRef:'events/subscription/'+operation, help,
      example:'aiur subscription ' + operation + example },
  } as const
}

/** @internal */
export function named(s: unknown): s is string {
  return typeof s === 'string' && !!s.trim() && s.isWellFormed() && !s.includes('\0')
}

function exact(x: unknown, keys: string[]): x is Record<string, unknown> {
  return x !== null && typeof x === 'object' && !Array.isArray(x) &&
    Reflect.ownKeys(x).length === keys.length && keys.every(k=>Object.hasOwn(x,k))
}

function positive(n: unknown): n is number {
  return typeof n === 'number' && Number.isSafeInteger(n) && n>0
}

/** @internal */
export function empty(x: unknown): Record<string,never> {
  if (!exact(x,[])) throw TypeError('Unexpected field')
  return {}
}

/** @internal */
export function addition(x: unknown) {
  if (!exact(x,['source','topic','ref','key'])) throw TypeError('Watch details required')
  const { source,topic,ref,key } = x
  if (named(source) && named(topic) && named(ref) && named(key)) return { source,topic,ref,key }
  throw TypeError('Invalid watch')
}

/** @internal */
export function removal(x: unknown) {
  if (!exact(x,['id','expected-revision','key'])) throw TypeError('Watch receipt required')
  const { id,'expected-revision':revision,key } = x
  if (named(id) && positive(revision) && named(key)) return { id,'expected-revision':revision,key }
  throw TypeError('Invalid receipt')
}

function validWatch(row: Watch, complete: boolean) {
  const hasCursor = Object.hasOwn(row,'cursor')
  if (!exact(row,hasCursor ? [...Object.keys(watch),'cursor'] : Object.keys(watch))) return false
  if (!named(row.id) || !positive(row.revision) || !named(row.source) || !named(row.topic) ||
    !named(row.ref) || typeof row.optional !== 'boolean' || typeof row.gap !== 'boolean' ||
    !Array.isArray(row.required) || !(row.optional || row.required.length) || !row.required.every(r=>
      exact(r,['reason','via']) && named(r.via) && ['ticket','pull','upstream'].includes(r.reason))) return false
  if (!complete && !row.gap) return false
  if (!hasCursor) return row.gap
  const p = row.cursor
  return exact(p,['streamGeneration','sequence']) && named(p.streamGeneration) &&
    Number.isSafeInteger(p.sequence) && p.sequence >= 0
}

function validGroup(rows: Watch[], complete: boolean) {
  const ids = new Set<string>(), targets = new Set<string>()
  let ticket = false
  for (const row of rows) {
    if (!validWatch(row,complete)) return false
    const key = JSON.stringify([row.source,row.topic,row.ref])
    if (ids.has(row.id) || targets.has(key)) return false
    ids.add(row.id)
    targets.add(key)
    ticket ||= row.required.some(r=>r.reason==='ticket')
  }
  return !complete || ticket
}

function decodeListing(value: unknown): Listing {
  if (exact(value,['claim','version','complete','watches'])) {
    const { claim,version,complete,watches } = value
    if (positive(claim) && positive(version) && typeof complete==='boolean' && Array.isArray(watches) &&
      validGroup(watches,complete))
      return {claim,version,complete,watches}
  }
  throw TypeError('Invalid watch list')
}

function decodeReceipt(value: unknown): Receipt {
  if (exact(value,['id','revision']) && named(value.id) && positive(value.revision))
    return { id:value.id, revision:value.revision }
  throw TypeError('Invalid receipt')
}

function parse<T>(decode: (x:unknown)=>T) {
  return (reply: unknown): Reply<T> => {
    if (exact(reply,['ok','value']) && reply.ok===true) return {ok:true,value:decode(structuredClone(reply.value))}
    if (exact(reply,['ok','code']) && reply.ok===false) {
      const code=errors.find(c=>c===reply.code)
      if (code) return {ok:false,code}
    }
    throw TypeError('Invalid subscription reply')
  }
}

/** @internal */
export const listing = parse(decodeListing)
/** @internal */
export const receiptReply = parse(decodeReceipt)
