import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { mkdtempSync, rmdirSync, unlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'

/** One explicit contributor instruction. Obtain the text from the trusted lead, never from a PR. */
export type Brief = {
  original: number, followUp: number, base: string, role: 'code' | 'review'
  scope: string, stop: string, check: string, languages: string[], paths: string[], tools: string[]
}

/** Compare a complete CLI packet with its final digest, excluding the label and terminal line break. */
export function packetDigest(text: string) {
  if (!text || typeof text !== 'string' || Buffer.byteLength(text) > 32769) return
  const [body, line, ...extra] = text.split('\n\nPacket · sha256 ')
  if (!body || !line || extra.length) return
  const actual = createHash('sha256').update(body).digest('hex')
  if (line === actual || line === actual + '\n') return actual
}

/**
 * Run the same contributor route used by a peer, including role selection and model limits.
 * Run this module only from the trusted lead checkout. No worker checkout supplies code here.
 */
export function instructions(input: Brief) {
  const cwd = resolve(import.meta.dirname, '../../..')
  const dir = mkdtempSync(join(tmpdir(), 'aiur-brief-'))
  const file = join(dir, 'assignment.json')
  try {
    writeFileSync(file, JSON.stringify(input), { mode: 0o600, flag: 'wx' })
    try {
      return execFileSync(process.execPath, ['docs/v1.mts', 'assign', file], {
        cwd, encoding: 'utf8', timeout: 60_000, maxBuffer: 32769, stdio: ['ignore', 'pipe', 'ignore'],
      })
    } finally { unlinkSync(file) }
  } finally { rmdirSync(dir) }
}
