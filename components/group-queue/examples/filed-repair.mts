// Raise a repair at the ticket where it was really filed. The original ticket can be closed for long, so its queue item is the wrong one.
// Intake says where the report is, Tracker says what that ticket is now, and Tickets says if the repair is still needed.
// `raiseRepair` then decides and saves as before. It files no ticket, sends no notice and ranks nothing itself.
import type { Records } from '../../group-intake/examples/repair-pickup.mts'
import { stepKey } from '../../group-intake/src/outcomes.ts'
import { checkPickup, type Pickup, type PickupFacts } from '../../group-intake/src/pickup.ts'
import { repair, type Repair } from '../../group-tickets/src/repair.ts'
import { raiseRepair, type RaiseRequest, type RaiseResult, type RaiseReview, type RaiseWriter } from '../src/raise.ts'

/** `key` is the repair that the caller saw, `original` names the broken promise in the records, and `report` is one step of Intake that asked for the repair. Retry with the same one. */
export type FiledRaise = RaiseRequest & { original: string, report: Pick<Pickup, 'ref' | 'version' | 'workKey'> }

/** One queue item and the ticket behind it. */
export type QueueItem = { work: string, scope: string, ref: string, generation: string }

type Transaction = Parameters<Parameters<RaiseWriter['transact']>[1]>[0]
/**
 * The writer of `raiseRepair`. Its lock also covers the records of Intake, Tracker and Tickets. Undefined means that a read failed.
 * Return the answer of the run that was committed. If there is none, or the commit is not certain, throw.
 */
export type FiledWriter = {
  transact(queue: string, decide: (tx: Omit<Transaction, 'review'> & {
    /** `access` is the right of this actor in Intake now. */
    records(project: string): Omit<Records, 'claims'> & Pick<PickupFacts, 'access'> | undefined
    /** Every item of this project in this queue. */
    items(project: string): readonly QueueItem[] | undefined
    /** The explicit decisions about this item and its policy. `atOpen` belongs to this item and this repair, never to the original ticket. */
    decision(work: string, key: string): Pick<RaiseReview, 'atOpen' | 'explicit' | 'policy' | 'maxPlaces' | 'reason'> | undefined
  }) => FiledResult): FiledResult
}

type Why = Exclude<Repair['state'], 'open'> | Exclude<ReturnType<typeof checkPickup>, 'ready'> |
  'other repair' | 'not filed' | 'being merged' | 'not in the queue' | 'more than one item' | 'other generation'
/** `withheld`: the last run saved nothing, and the one increase was still there. Ask again when `why` has changed. */
export type FiledResult = { outcome: RaiseResult } | { outcome: 'withheld', why: Why }

/**
 * Has Tracker begun to copy this ticket into another one, with no edit of either since? Then the work is about to count there.
 * This cannot see a merge that had nothing to copy, or that nobody continues one, or that a new claim stops it. Whoever approved it has to finish it, or edit one of the two tickets.
 */
function merging(tickets: Records['tickets'], ref: string, revision: string) {
  return [...tickets.values()].some(({ open, copied, revision: now }) => {
    if (!open || copied?.revision !== now) return false
    // Tracker names a transfer by its source and survivor, each with the approved revision.
    const [, source, approved] = JSON.parse(copied.transfer) as string[]
    return source === ref && approved === revision
  })
}

/** Follow the repair from its promise to one queue item, or say what is missing. */
function locate({ project, queue, key, actor, original, report }: FiledRaise, tx: Parameters<Parameters<FiledWriter['transact']>[1]>[0]): RaiseReview | Why {
  const records = tx.records(project), head = tx.read(queue), grant = tx.grant(project, key)
  if (!records || records.access === 'unknown') return 'unavailable'
  // The right for the queue is not the right for Intake, and every later reason says something about the work.
  if (records.access !== 'publish') return 'denied'
  if (!records.complete.ledger || !records.complete.tracker || !head || !grant) return 'unavailable'
  const { ledger, tickets, keys, complete, access } = records, promise = records.repairs.get(original)
  if (promise?.history.original.scope !== project) return 'not filed'
  if (!promise.checks) return 'unavailable'
  const now = repair(promise.history, promise.links, promise.checks)
  if (now.state !== 'open') return now.state
  // After a proof and a new failure this report belongs to the finished repair.
  if (now.key !== key) return 'other repair'
  const ref = keys.get(stepKey(project, { workKey: key })), ticket = ref && tickets.get(ref)
  if (now.start || !ticket) return 'not filed'

  // The report has to be confirmed at the same open ticket. Intake decides that.
  const { generation, revision } = ticket, step = ledger.outcomes.get(report.ref)?.versions.at(-1)?.steps.find(({ workKey }) => workKey === report.workKey)
  const linked = step && keys.get(stepKey(project, step)), other = linked && tickets.get(linked)
  const status = checkPickup({ ...report, project, actor, grant, ticket: ref, generation, revision }, { project, actor, grant, access, complete: complete.ledger, ledger,
    link: other ? { ...other, project, workKey: report.workKey, ticket: linked, complete: complete.tracker } : null })
  // With complete records only a missing link is left.
  if (status === 'unavailable') return 'not filed'
  if (status !== 'ready') return status
  if (merging(tickets, ref, revision)) return 'being merged'

  const items = tx.items(project)?.filter(item => item.scope === project && item.ref === ref)
  if (!items) return 'unavailable'
  if (items.length !== 1) return items.length ? 'more than one item' : 'not in the queue'
  const [{ work }] = items, decision = tx.decision(work, key)
  if (items[0].generation !== generation) return 'other generation'
  return decision ? { ...decision, project, queue, revision: head.revision, work, generation, repair: now } : 'unavailable'
}

/**
 * Give a filed repair its one increase. Everything is read under the lock of `raiseRepair`, after its own check of the right and of an earlier increase,
 * so a retry after a lost reply gets the first answer, also if the ticket has moved since.
 */
export function raiseFiledRepair(request: FiledRaise, writer: FiledWriter): FiledResult {
  const { project, queue, key, actor } = request
  let answer: FiledResult | undefined
  const outcome = raiseRepair({ project, queue, key, actor }, {
    transact(_, decide) {
      // A reason leaves a run only with its answer. After a rollback or a throw there is none, and nobody knows what was saved since.
      answer = writer.transact(queue, tx => {
        let why: Why | undefined
        const outcome = decide({
          get actor() { return tx.actor }, nextRevision: tx.nextRevision,
          allowed: id => tx.allowed(id), read: id => tx.read(id), receipt: id => tx.receipt(id), priorities: (scope, works) => tx.priorities?.(scope, works),
          grant: (scope, id) => tx.grant(scope, id), effect: (scope, id) => tx.effect(scope, id), saveRaise: (...args) => tx.saveRaise(...args),
          review() {
            const found = locate(request, tx)
            if (typeof found !== 'string') return found
            why = found
          },
        })
        // A right that ended during the decision hides the reason too.
        return why && outcome === 'unavailable' ? { outcome: 'withheld', why } : { outcome }
      })
      return answer.outcome === 'withheld' ? 'unavailable' : answer.outcome
    },
  })
  return answer ?? { outcome }
}
