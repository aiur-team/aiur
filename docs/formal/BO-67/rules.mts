export type Operation = { owner: 'editor' | 'other'; name: 'listScenes' | 'deleteScene'; major: 1 | 2; effect: 'read' | 'write' }

export type Binding = { tool: string; operation: Operation }

/** Binds one selected operation, or says why not. */
export function plan(
  operations: readonly Operation[],
  selected: string
): Binding | 'unknown' | 'ambiguous' | 'confirmation required' {
  const found = operations.filter(({ owner, name }) => selected === owner + '.' + name || selected === name)
  if (found.length === 0) return 'unknown'
  if (found.length > 1) return 'ambiguous'
  const [operation] = found
  // Keep a copy. The host may change its own object later.
  return operation.effect === 'read'
    ? { tool: operation.owner + '.' + operation.name, operation: { ...operation } }
    : 'confirmation required'
}

/** What the host has at one moment. */
export type Host = { operation: Operation | null; member: boolean; scenes: readonly string[] }

export type Reply = { scenes: readonly string[] } | 'invalid input' | 'denied' | 'unknown tool' | 'changed'

/** What the app itself answers at this moment. */
export const direct = ({ member, scenes }: Host, project: string | null): Reply =>
  project === null ? 'invalid input' : member && project === 'P' ? { scenes } : 'denied'

/** Compares every part of two operations. */
export const same = (a: Operation, b: Operation | null) =>
  b !== null && a.owner === b.owner && a.name === b.name && a.major === b.major && a.effect === b.effect

/**
 * Runs one tool call, or stops it before the handler. `listed` is the host when the call came in. `now` is the host when it runs.
 */
export function call(
  binding: Binding,
  tool: string,
  project: string | null,
  _listed: Host,
  now: Host
): { reply: Reply; handlers: 0 | 1 } {
  if (tool !== binding.tool) return { reply: 'unknown tool', handlers: 0 }
  if (binding.operation.effect !== 'read' || !same(binding.operation, now.operation)) return { reply: 'changed', handlers: 0 }
  if (project === null) return { reply: 'invalid input', handlers: 0 }
  return { reply: direct(now, project), handlers: 1 }
}

/** The read of the examples. */
export const list: Operation = { owner: 'editor', name: 'listScenes', major: 1, effect: 'read' }

/** The selected read of the examples. */
export const binding: Binding = { tool: 'editor.listScenes', operation: list }

/** Every operation that the two owners could declare. */
export const operations: Operation[] = (['editor', 'other'] as const).flatMap(owner =>
  (['listScenes', 'deleteScene'] as const).flatMap(name =>
    ([1, 2] as const).flatMap(major => (['read', 'write'] as const).map(effect => ({ owner, name, major, effect })))
  )
)
