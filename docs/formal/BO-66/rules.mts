export type Device = 'phone' | 'desk'

export type RequestId = 'r1' | 'r2'

export type Receipt = { request: RequestId; device: Device; pairing: number; rev: number; withdrawn: boolean }

export type Facts = {
  request: RequestId
  device: Device
  event: 'needed' | 'closed'
  rev: number // the event as it was delivered, maybe late
  status: 'open' | 'closed' | 'unknown'
  current: number
  paired: boolean
  pairing: number
  access: boolean
  subscribed: boolean
  receipts: readonly Receipt[] | 'incomplete'
}

export type Notice = 'skip' | 'refresh' | { effect: 'alert'; key: string } | { effect: 'withdraw'; key: string; original: string }

/**
 * Builds the key of one alert or withdrawal. Fields stay apart, because a name can contain any separator.
 */
export const keyOf = (
  project: string,
  recipient: string,
  request: string,
  device: string,
  pairing: number,
  rev: number,
  effect: string
) => JSON.stringify([project, recipient, request, device, pairing, rev, effect])

/** The key of one effect for these facts. */
export const key = ({ request, device, pairing, rev }: Facts, effect: string) =>
  keyOf('p', 'u', request, device, pairing, rev, effect)

/** Decides what one delivered event sends to one device now. */
export function preview(facts: Facts): Notice {
  const { request, device, event, rev, status, current, paired, pairing, access, subscribed, receipts } = facts
  if (!paired || !access) return 'skip'
  if (status === 'unknown' || receipts === 'incomplete') return 'refresh'
  const mine = receipts.find(
      receipt => receipt.request === request && receipt.device === device && receipt.pairing === pairing && receipt.rev === rev
    ),
    open = status === 'open' && rev === current
  if (event === 'needed') return open && subscribed && !mine ? { effect: 'alert', key: key(facts, 'alert') } : 'skip'
  return !open && mine && !mine.withdrawn
    ? { effect: 'withdraw', key: key(facts, 'withdraw'), original: key(facts, 'alert') }
    : 'skip'
}

/** `sent` is what the relay really admitted. The sender may not know all of it. */
export type World = {
  current: 1 | 2
  open: boolean
  // Another Request of the same project, which also begins at revision 1.
  secondOpen: boolean
  known: boolean
  access: boolean
  phone: { paired: boolean; pairing: 1 | 2; subscribed: boolean }
  complete: boolean
  sent: readonly Receipt[]
}

export type Event =
  | { type: 'deliver'; request: RequestId; device: Device; event: 'needed' | 'closed'; rev: 1 | 2; receipt: 'kept' | 'lost' }
  | {
      type:
        | 'answered'
        | 'second answered'
        | 'new revision'
        | 'status lost'
        | 'status read'
        | 'access ends'
        | 'phone revoked'
        | 'phone paired again'
        | 'phone unsubscribes'
        | 'receipts read'
    }

/** Two open Requests, a paired phone and no alerts yet. */
export const start: World = {
  current: 1,
  open: true,
  secondOpen: true,
  known: true,
  access: true,
  phone: { paired: true, pairing: 1, subscribed: true },
  complete: true,
  sent: []
}

/** Collects what the sender can see for one device and event. */
export function facts(world: World, device: Device, event: 'needed' | 'closed', rev: number, request: RequestId = 'r1'): Facts {
  const phone = device === 'phone' ? world.phone : { paired: true, pairing: 1, subscribed: true },
    open = request === 'r1' ? world.open : world.secondOpen
  return {
    request,
    device,
    event,
    rev,
    status: !world.known ? 'unknown' : open ? 'open' : 'closed',
    current: request === 'r1' ? world.current : 1,
    access: world.access,
    ...phone,
    receipts: world.complete ? world.sent : 'incomplete'
  }
}

/** Applies one event to the world, with the decision under test. */
export function step(world: World, event: Event, rule = preview): World {
  switch (event.type) {
    case 'answered':
      return { ...world, open: false }
    case 'second answered':
      return { ...world, secondOpen: false }
    case 'new revision':
      return world.current === 1 && world.open ? { ...world, current: 2 } : world
    case 'status lost':
      return { ...world, known: false }
    case 'status read':
      return { ...world, known: true }
    case 'access ends':
      return { ...world, access: false }
    case 'phone revoked':
      return { ...world, phone: { ...world.phone, paired: false } }
    case 'phone paired again':
      return world.phone.paired
        ? world
        : { ...world, phone: { ...world.phone, paired: world.phone.pairing === 1, pairing: 2, subscribed: true } }
    case 'phone unsubscribes':
      return { ...world, phone: { ...world.phone, subscribed: false } }
    case 'receipts read':
      return { ...world, complete: true }
  }
  const { request, device, rev } = event,
    seen = facts(world, device, event.event, rev, request),
    notice = rule(seen)
  if (typeof notice === 'string') return world
  const next = { ...world, complete: world.complete && event.receipt === 'kept' }
  if (notice.effect === 'alert')
    return { ...next, sent: [...world.sent, { request, device, pairing: seen.pairing, rev, withdrawn: false }] }
  return {
    ...next,
    sent: world.sent.map(receipt =>
      key({ ...seen, ...receipt }, 'alert') === notice.original ? { ...receipt, withdrawn: true } : receipt
    )
  }
}
