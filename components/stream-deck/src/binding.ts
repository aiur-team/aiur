type Frame = {
  key: number, frame: string, generation: number
  actor: string, instance: string, project: string, revision: string
}
type Operation = {
  owner: string, operation: string, major: number
  effect: 'read' | 'preview' | 'change' | 'execute' | 'delegate'
}

/** Snapshot of the exact installed operation and target shown on a confirmed key redraw. */
export type Binding = Readonly<Frame & Operation>

type Resolution = 'stale' | 'unavailable' | { reviewRequired: string } | {
  intent: string, target: string, expectedRevision: string
  owner: string, major: number, effect: Operation['effect'], actor: string, instance: string
}

/** Current sidecar selection, validated declaration and policy for this actor and operation. */
export type Target = Readonly<Frame & {
  /** Resolve through Shared Contracts first. Omit when absent, ambiguous or unsupported. */
  installed?: Readonly<Operation> | null
  /** True only when the sidecar can attribute a mutable press to its displayed target. */
  reliable?: boolean
} & (
  { policy: 'allow' | 'unavailable' } |
  { policy: 'review', review: { revision: string, href: string } }
)>

const named = (s: unknown) => typeof s === 'string' && s.trim() !== '' && s.isWellFormed() && !s.includes('\0')
const positive = (n: number) => Number.isSafeInteger(n) && n > 0

function sameFrame(a: Frame, b: Frame) {
  return a.key === b.key && a.frame === b.frame && a.generation === b.generation && a.actor === b.actor &&
    a.instance === b.instance && a.project === b.project && a.revision === b.revision
}

function sameOperation(a: Operation, b: Operation) {
  return a.owner === b.owner && a.operation === b.operation && a.major === b.major && a.effect === b.effect
}

function reviewLink(href: string) {
  if (!named(href) || /[\s\\\x00-\x1f]/.test(href)) return false
  if (href.startsWith('/')) return !href.startsWith('//')
  const url = /^https:\/\/[^/]/.test(href) && URL.parse(href)
  return url && !url.username && !url.password
}

/**
 * Resolve a key locally without invoking the operation. The owner must recheck permission and revision.
 * @param press - Original binding captured by the sidecar at key-down.
 * @param displayed - Last confirmed redraw. Clear on disconnect or replacement and use a new frame ID on redraw.
 * @param current - Fresh target and policy at release. The owner supplies a trusted HTTPS or site-relative review link.
 * @returns An intent, a review link alone, or a refusal. No delivery or confirmation is implied.
 */
export function resolvePress(
  press: Binding, displayed: Binding | null | undefined, current: Target | null | undefined,
): Resolution {
  if (!press || !displayed || !current) return 'stale'
  const { key, frame, generation, actor, instance, project, revision, owner, operation, major, effect } = press
  const captured = { key, frame, generation, actor, instance, project, revision, owner, operation, major, effect }
  if (!Number.isSafeInteger(key) || key < 0 || !positive(generation) ||
      ![frame, actor, instance, project, revision].every(named) ||
      !sameFrame(captured, displayed) || !sameFrame(captured, current)) return 'stale'

  const { installed, policy } = current
  if (!installed || !named(owner) || !named(operation) || !positive(major)) return 'unavailable'
  if (!sameOperation(captured, displayed) || !sameOperation(captured, installed)) return 'stale'
  if (effect !== 'read' && effect !== 'preview') {
    if (!['change', 'execute', 'delegate'].includes(effect) || current.reliable !== true) return 'unavailable'
  }
  if (policy === 'review') {
    const review = current.review
    if (!review || review.revision !== revision) return 'stale'
    const { href } = review
    if (!reviewLink(href)) return 'unavailable'
    return { reviewRequired: href }
  }
  if (policy !== 'allow') return 'unavailable'
  return { intent: operation, target: project, expectedRevision: revision, owner, major, effect, actor, instance }
}
