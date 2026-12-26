// Two package owners for the examples of BO-21.
import type { Owner } from './settings.mts'

export const count = (value: unknown) => Number.isSafeInteger(value) && Number(value) > 0
export const workspace = (slots = 1): Owner => ({ id: 'workspace', fields: { slots: { default: slots, valid: count }, idle: { default: 24, valid: count } } })
export const review: Owner = { id: 'review', fields: { required: { default: true, valid: value => typeof value === 'boolean', last: 'project' } } }
