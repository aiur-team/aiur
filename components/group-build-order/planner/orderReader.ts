import { readOrder, isEdgeKind } from './readOrder.ts'
import { analyzeOrder, type Order } from './analyzeOrder.ts'

type Saved = Extract<ReturnType<typeof readOrder>, { ok: true }>['value']
type Roles = Saved['tickets'][number]['roles']
type Input = Pick<Order, 'revision' | 'gates'> & {
  tickets: readonly { id: string, kind?: string, roles?: { [Name in keyof Roles]?: readonly string[] } }[]
  edges: readonly Order['edges'][number][]
}
type Check = (value: unknown) => boolean

function invoke(input: unknown) {
  const order = readOrder(input)
  if (order.ok) {
    // A saved plan supplies no independent evidence that a check or gate passed.
    const analysis = analyzeOrder(order.value)
    if (analysis.ok) return { ok: true, value: { ...order.value, holds: analysis.holds } } as const
  }
  return { ok: false, code: 'invalid' } as const
}

type Reply = ReturnType<typeof invoke>
type Result = Extract<Reply, { ok: true }>['value']

/** @internal The SDK uses the same BO-04 wire shape as the CLI, with the owner's closed sets of kinds. */
export function reader(inputShape: Check, resultShape: Check) {
  function parseIn(value: unknown): Input {
    if (inputShape(value) && (value as Input).edges.every(edge => isEdgeKind(edge.kind))) return value as Input
    throw new TypeError('Invalid saved order')
  }

  function parseOut(reply: unknown): Reply {
    if (!reply || typeof reply !== 'object' || !('ok' in reply)) throw new TypeError('Missing saved order reply')
    const keys = Object.keys(reply)
    if (keys.length !== 2 || !keys.includes('ok')) throw new TypeError('Unexpected reply fields')
    if (reply.ok === false && keys.includes('code') && 'code' in reply && reply.code === 'invalid') {
      return { ok: false, code: 'invalid' }
    }
    if (reply.ok === true && keys.includes('value') && 'value' in reply && resultShape(reply.value)) {
      const value = reply.value as Result
      if (value.edges.every(edge => isEdgeKind(edge.kind)) &&
          value.holds.every(hold => hold.kind === 'check' || hold.kind === 'gate')) return { ok: true, value }
    }
    throw new TypeError('Invalid saved order reply')
  }

  return { parseIn, parseOut, invoke }
}
