import { spawn } from 'node:child_process'
import { dirname, isAbsolute } from 'node:path'
import { isDeepStrictEqual } from 'node:util'

type Operation = { owner: string, id: string, major: number, version: string, effect: string }
type Binding<I, O> = Operation & { parseIn(value: unknown): I, parseOut(value: unknown): O }
type Scope = { project: string, key?: string }

/** One installed BO-43 artifact. The trusted package loader supplies an absolute path and the binary's declaration. */
export type NativeTool = Operation & { platform: string, arch: string, file: string }

const limit = 1024 * 1024
const named = (s: unknown) => typeof s === 'string' && s.trim() !== '' && s.isWellFormed()

function select(operation: Operation, tools: readonly NativeTool[]) {
  const { owner, id, major, version, effect } = operation
  const fields = ['owner', 'id', 'major', 'version', 'effect']
  if (!fields.every(k => Object.hasOwn(operation, k)) || !named(owner) || !named(id) || !named(effect)) return 'undeclaredOperation'
  if (!Number.isSafeInteger(major) || major < 1) return 'unsupportedMajor'
  const matches = tools.filter(t => t.platform === process.platform && t.arch === process.arch)
  if (!matches.length) return 'platformMissing'
  if (matches.length !== 1) return 'unavailable'
  const [tool] = matches
  if (![...fields, 'platform', 'arch', 'file'].every(k => Object.hasOwn(tool, k))) return 'undeclaredOperation'
  if (tool.owner !== owner || tool.id !== id || tool.effect !== effect) return 'undeclaredOperation'
  if (major !== tool.major) return 'unsupportedMajor'
  const { file } = tool
  if (!named(version) || tool.version !== version || !named(file) || !isAbsolute(file)) return 'unavailable'
  return { owner, id, major, version, effect, file }
}

type Reply = { value: unknown } | 'notSent' | 'lost' | 'invalidReply'
type Failure = 'invalidInput' | 'invalidReply' | 'undeclaredOperation' | 'unsupportedMajor' | 'unavailable'
  | 'platformMissing' | 'cancelledBeforeDispatch' | { status: 'uncertain' | 'invalidReply', project: string, key: string }

function exchange(file: string, payload: string, signal?: AbortSignal): Promise<Reply> {
  return new Promise(resolve => {
    const child = spawn(file, [], {
      cwd: dirname(file), env: {}, shell: false, windowsHide: true, stdio: ['pipe', 'pipe', 'ignore'],
    })
    let started = false, failed = false, size = 0
    const chunks: Buffer[] = []
    function stop() {
      if (failed) return
      failed = true
      child.kill('SIGKILL')
      // A surviving helper can hold a copy of stdout past the selected tool's exit.
      child.stdin.destroy()
      child.stdout.destroy()
      resolve(size > limit ? 'invalidReply' : 'lost')
    }
    const timer = setTimeout(stop, 15_000)
    signal?.addEventListener('abort', stop, { once: true })
    child.on('error', () => { failed = true })
    child.stdin.on('error', stop)
    child.stdout.on('error', stop)
    child.once('spawn', () => {
      started = true
      if (!failed) child.stdin.end(payload)
    })
    child.stdout.on('data', (chunk: Buffer) => {
      size += chunk.length
      if (size > limit) stop()
      else chunks.push(chunk)
    })
    child.once('close', code => {
      clearTimeout(timer)
      signal?.removeEventListener('abort', stop)
      if (!started) return resolve('notSent')
      if (size > limit) return resolve('invalidReply')
      if (failed || code !== 0 || signal?.aborted) return resolve('lost')
      try {
        const text = new TextDecoder('utf-8', { fatal: true }).decode(Buffer.concat(chunks))
        resolve({ value: JSON.parse(text) })
      } catch {
        resolve('invalidReply')
      }
    })
  })
}

/**
 * Bind one trusted package to its installed platform tool. Send one UTF-8 JSON line containing project, optional
 * change key and input. Require one JSON value on stdout. Each direction is limited to 1 MiB. Ignore stderr.
 * @param operation - Selected owner declaration, exact package version and synchronous throwing codecs.
 * @param tools - Trusted, installed variants for this operation only. No arguments or environment come from input.
 * @returns A single-call transport. Preserve the key on possible effects and never retry or switch tools.
 */
export function nativeTransport<I, O>(operation: Binding<I, O>, tools: readonly NativeTool[]) {
  const { parseIn, parseOut, effect } = operation
  const initial = select(operation, tools)
  return async (input: I, scope: Scope, signal?: AbortSignal): Promise<O | Failure> => {
    const { project, key } = scope ?? {}
    const change = effect !== 'read' && effect !== 'preview'
    if (!named(project) || (change && !named(key))) return 'invalidInput'
    const pending = change && key !== undefined ? { project, key } : undefined
    let payload
    try {
      const request = parseIn(input)
      if (request === undefined) return 'invalidInput'
      payload = JSON.stringify({ project, key: pending?.key, input: request }) + '\n'
      if (Buffer.byteLength(payload) > limit) return 'invalidInput'
    } catch {
      return 'invalidInput'
    }

    if (typeof initial === 'string') return initial
    const current = select(operation, tools)
    if (typeof current === 'string') return current
    if (!isDeepStrictEqual(current, initial)) return 'unavailable'
    if (signal?.aborted) return 'cancelledBeforeDispatch'
    const reply = await exchange(current.file, payload, signal).catch(() => 'notSent' as const)
    if (reply === 'notSent') return 'unavailable'
    if (reply === 'lost') return pending ? { status: 'uncertain', ...pending } : 'unavailable'
    if (typeof reply === 'object') {
      try {
        return parseOut(reply.value)
      } catch { /* A malformed reply cannot rule out a write. */ }
    }
    return pending ? { status: 'invalidReply', ...pending } : 'invalidReply'
  }
}
