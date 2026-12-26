import { type Device, type Event, type RequestId } from './rules.mts'

/** Describes one delivered event. */
export const deliver = (
  device: Device,
  event: 'needed' | 'closed',
  rev: 1 | 2 = 1,
  receipt: 'kept' | 'lost' = 'kept',
  request: RequestId = 'r1'
): Event => ({ type: 'deliver', request, device, event, rev, receipt })
