import { createHash } from 'node:crypto'
import { copyBinding, encodeAdmission, storedText, validAttemptKey, type Admission } from './identity.ts'
import type { CodexGrant, CodexObservation } from './codex.ts'
import type { Receipt } from './recovery.ts'

/** @internal Check bytes without saving the prompt, provider credentials or a workspace path. */
export const promptHash = (value: string) => createHash('sha256').update(value, 'utf8').digest('hex')

/** @internal Bind the locally admitted scope to the native coordinates observed on a later read. */
export function fingerprint(scope: Admission & Pick<CodexGrant,
  'binding' | 'threadId' | 'sessionId' | 'cwd' | 'modelProvider' | 'historyMode' | 'promptDigest'>) {
  return promptHash(JSON.stringify([copyBinding(scope.binding), encodeAdmission(scope),
    scope.threadId, scope.sessionId, scope.cwd, scope.modelProvider, scope.historyMode, scope.promptDigest]))
}

const object = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value)
const id = (value: unknown): value is string => validAttemptKey(value)

/** @internal Only an accepted first turn can confirm an ID. Any supplied items must agree with the sent input. */
export function startedId(result: unknown, client: string, promptDigest: string) {
  if (!object(result) || result.error != null || !object(result.turn)) return
  const { id: turn, rootTurnId, status, items, itemsView, error } = result.turn
  if (!id(turn) || (rootTurnId != null && rootTurnId !== turn) || !Array.isArray(items) ||
      (status !== 'inProgress' && status !== 'completed') || error != null) return
  if (items.length && ((itemsView !== undefined && itemsView !== 'full') || firstInput(items, client) !== promptDigest)) return
  return turn
}

type Original = { scope: string, client: string, issued: number }

// clientId identifies a candidate. Even a second input with the same label can be steering.
function firstInput(items: unknown, client: string) {
  if (!Array.isArray(items)) return
  const ids = new Set<string>()
  for (const item of items) {
    if (!object(item) || !id(item.id) || ids.has(item.id)) return
    // Only agent messages may follow the one user input on this legacy route.
    if (ids.size && (item.type !== 'agentMessage' || typeof item.text !== 'string')) return
    ids.add(item.id)
  }
  const first = items[0]
  if (first?.type !== 'userMessage' || first.clientId !== client ||
      !Array.isArray(first.content) || first.content.length !== 1) return
  const [part] = first.content
  if (!object(part) || part.type !== 'text' || !storedText(part.text)) return
  if (part.text_elements !== undefined && (!Array.isArray(part.text_elements) || part.text_elements.length)) return
  return promptHash(part.text)
}

function originalStatus(history: unknown, original: Original, witness: CodexObservation) {
  if (!object(history) || history.error != null || history.nextCursor != null || !object(history.thread)) return
  const { thread } = history
  const { binding, threadId, turnId } = witness
  const { sessionId, cwd, modelProvider } = thread
  if (thread.id !== threadId || !id(sessionId) || !id(cwd) || !id(modelProvider) ||
      thread.ephemeral !== false || thread.forkedFromId != null || thread.parentThreadId != null ||
      thread.model !== binding.model || (binding.effort !== undefined && thread.reasoningEffort !== binding.effort) ||
      thread.historyMode !== 'legacy' || thread.nextCursor != null ||
      !Array.isArray(thread.turns) || thread.turns.length !== 1) return
  const [turn] = thread.turns
  if (!object(turn) || turn.id !== turnId || turn.itemsView !== 'full' ||
      (turn.rootTurnId != null && turn.rootTurnId !== turnId)) return
  if (!object(thread.status) || (thread.status.type !== 'idle' && thread.status.type !== 'notLoaded' &&
      !(thread.status.type === 'active' && turn.status === 'inProgress'))) return
  // Native history timestamps have second precision. An absent time cannot tighten the operator's window.
  const earliest = Math.floor(original.issued / 1000)
  const latest = Math.floor(Math.min(witness.deadlineMs, witness.finishedMs ?? Infinity) / 1000)
  const { startedAt, completedAt } = turn
  for (const time of [startedAt, completedAt]) {
    if (time != null && (typeof time !== 'number' || !Number.isSafeInteger(time) || time < earliest || time > latest)) return
  }
  if (typeof startedAt === 'number' && typeof completedAt === 'number' && startedAt > completedAt) return
  const promptDigest = firstInput(turn.items, original.client)
  if (!promptDigest || fingerprint({ ...witness, sessionId, cwd, modelProvider,
    historyMode: thread.historyMode, promptDigest }) !== original.scope) return
  const { status } = turn
  if (status === 'failed' || status === 'interrupted') return status
  if ((status === 'completed' || status === 'inProgress') && turn.error == null) return status
}

/** @internal A complete native history identifies the turn. Only an independent observer can prove exit and publication. */
export function confirmedTurn(history: unknown, original: Original, witness: CodexObservation, result: boolean): Receipt | undefined {
  const status = originalStatus(history, original, witness)
  if (!status) return
  const { inputHash, revision, limitRef, deadlineMs, exit, finishedMs, answerRef, outputDigest } = witness
  const base = { binding: copyBinding(witness.binding), session: witness.threadId, turn: 1,
    inputHash, revision, limitRef, deadlineMs, events: [] }
  if (exit === undefined) return { ...base, disposition: 'Started' }
  if (status === 'inProgress' || !Number.isSafeInteger(exit) || finishedMs === undefined ||
      !Number.isSafeInteger(finishedMs) || finishedMs < original.issued || finishedMs > deadlineMs) return
  const terminal = { ...base, disposition: 'Terminal' as const, exit }
  if (!result || status !== 'completed' || exit !== 0 || !storedText(answerRef) ||
      !storedText(outputDigest) || !/^[a-f0-9]{64}$/.test(outputDigest)) return terminal
  return { ...terminal, answerRef, outputDigest, outcome: 'answer' }
}
