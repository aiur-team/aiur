import { buildExecutor, type ExecutorEntry } from '../../components/vendor/v1/dashboard/src/build-executor.ts'
import type { BuildStamp } from '../../components/vendor/v1/dashboard/src/build.ts'
import type { DraftKey, SendReply } from '../../components/vendor/v1/conversation-widget/src/bind.ts'

const thread = 'example-executor', attempt = 'example-run'
const identity = ({ draftId, version }: DraftKey) => JSON.stringify([draftId, version])

export function exampleExecutor(stamp: BuildStamp, at: number, signal: AbortSignal, paint: () => void) {
  const entries: ExecutorEntry[] = [
    { id: 'preview', attempt: null, atMs: null, text: 'Sample chat · Replies stay on this page.' },
    { id: 'start', attempt, atMs: at - 380_000, text: 'Compare the Runner handoff with the original ticket.' },
    { id: 'status', attempt, atMs: at - 170_000, text: 'The change merged. Can another project start a worker and recover after a disconnect?' },
    { id: 'next', attempt, atMs: at - 55_000, text: 'I’ll try it from a clean project and check that a retry starts just one worker.' },
  ]
  const receipts = new Map<string, SendReply>()
  let pending = 0
  signal.addEventListener('abort', () => {
    clearTimeout(pending)
    receipts.clear()
    entries.length = 0
  }, { once: true })
  return buildExecutor({
    read(current) {
      if (signal.aborted || current.epoch !== stamp.epoch) return null
      return {
        stamp, expiresAtMs: stamp.expiresAtMs, observedAtMs: at, thread, attempt,
        writable: true, state: 'working', activity: 'Sample · Checking the Runner handoff', entries, gap: false,
      }
    },
    async send(current, message, request) {
      if (signal.aborted || request.aborted || stamp.epoch !== current.epoch ||
          message.scope.thread !== thread || message.scope.attempt !== attempt) return { status: 'denied' }
      const previous = receipts.get(identity(message))
      if (previous) return previous
      const messageId = 'local-' + entries.length
      const reply = { status: 'accepted' as const, messageId, draftId: message.draftId, version: message.version }
      entries.push({ id: messageId, atMs: at, text: message.text, attempt: null })
      receipts.set(identity(message), reply)
      clearTimeout(pending)
      pending = window.setTimeout(paint, 0)
      return reply
    },
    async lookup(_current, key, request) {
      return !signal.aborted && !request.aborted && receipts.get(identity(key)) || { status: 'uncertain' }
    },
  })
}
