import { type Device, type Event } from './rules.mts'

/** Describes one delivered event. */
export const deliver = (
  device: Device,
  event: 'needed' | 'closed',
  rev: 1 | 2 = 1,
  receipt: 'kept' | 'lost' = 'kept'
): Event => ({ type: 'deliver', device, event, rev, receipt })
