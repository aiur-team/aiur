import { lstatSync, renameSync, unlinkSync } from 'node:fs'
import { open, type FileHandle } from 'node:fs/promises'
import { basename, dirname, join, resolve, sep } from 'node:path'
import type { AudioSink } from './speak.ts'

const maxData = 0xffff_ffff - 36

function header(rate: number, bytes: number) {
  const wav = Buffer.alloc(44)
  wav.write('RIFF')
  wav.writeUInt32LE(36 + bytes, 4)
  wav.write('WAVEfmt ', 8)
  wav.writeUInt32LE(16, 16)
  wav.writeUInt16LE(1, 20)
  wav.writeUInt16LE(1, 22)
  wav.writeUInt32LE(rate, 24)
  wav.writeUInt32LE(rate * 2, 28)
  wav.writeUInt16LE(2, 32)
  wav.writeUInt16LE(16, 34)
  wav.write('data', 36)
  wav.writeUInt32LE(bytes, 40)
  return wav
}

function snapshot(frame: Uint8Array, remaining: number) {
  if (!(frame instanceof Uint8Array) || !frame.byteLength || frame.byteLength % 2 ||
      frame.byteLength > remaining) throw new Error('Invalid mono PCM16 frame')
  return Buffer.from(frame)
}

async function writeAt(file: FileHandle, data: Uint8Array, position: number) {
  const written = await file.write(data, 0, data.byteLength, position)
  if (written.bytesWritten !== data.byteLength) throw new Error('Short WAV write')
}

async function create(path: string) {
  const file = await open(path, 'wx', 0o600)
  const identity = await file.stat({ bigint: true }).catch(() => undefined)
  return { file, identity }
}

function sibling(path: string, identity: { dev: bigint, ino: bigint } | undefined) {
  const entry = lstatSync(path, { bigint: true, throwIfNoEntry: false })
  if (entry && (entry.dev !== identity?.dev || entry.ino !== identity.ino)) {
    throw new Error('WAV stage replaced')
  }
  return entry
}

type Save = {
  id: string
  signal: AbortSignal
  path: string
  opening: ReturnType<typeof create>
  bytes: number
  busy: boolean
  cancel: () => void
  cleanup?: Promise<boolean>
}

/**
 * Save mono, little-endian PCM16 with speak. Reuse one sink per authorized local destination.
 * @param destination - File in a trusted directory. Atomic replacement installs a private file in place of any existing link.
 * @param sampleRate - Declared samples per second. The sink does not resample.
 * @returns A Node file sink. Drain publishes the complete WAV. An unconfirmed cleanup blocks reuse.
 */
export function wavSink(destination: string, sampleRate: number): AudioSink {
  const valid = typeof destination === 'string' && destination.trim() !== '' &&
    !destination.includes('\0') && !destination.endsWith(sep) && !['.', '..'].includes(basename(destination)) &&
    Number.isInteger(sampleRate) && sampleRate > 0 && sampleRate <= 0x7fff_ffff
  const target = valid ? resolve(destination) : ''
  let active: Save | undefined
  const retired = new WeakSet<AbortSignal>()

  function release(save: Save) {
    save.signal.removeEventListener('abort', save.cancel)
    retired.add(save.signal)
    if (active === save) active = undefined
  }

  async function discard(save: Save) {
    // Only an exclusive open makes the sibling ours to remove. Close waits for outstanding I/O.
    const opened = await save.opening.catch(() => undefined)
    if (opened) {
      const closed = await opened.file.close().then(() => true, () => false)
      try {
        if (sibling(save.path, opened.identity)) unlinkSync(save.path)
      } catch {
        return false
      }
      if (!closed) return false
    }
    release(save)
    return true
  }

  function cancel(save: Save) {
    return save.cleanup ??= discard(save)
  }

  function start(id: string, signal: AbortSignal) {
    const path = join(dirname(target), `.aiur-${crypto.randomUUID()}.tmp`)
    const save: Save = {
      id, signal, path, bytes: 0, busy: false,
      opening: create(path),
      cancel: () => { void cancel(save) },
    }
    signal.addEventListener('abort', save.cancel, { once: true })
    return save
  }

  async function output(id: string, signal: AbortSignal, action: { frame: Uint8Array } | 'drain') {
    if (!valid || !id || signal.aborted || retired.has(signal)) throw new Error('Invalid WAV request')
    if (!active && action !== 'drain') active = start(id, signal)
    const save = active
    if (!save || save.id !== id || save.signal !== signal || save.busy || save.cleanup) {
      throw new Error('No matching writable WAV')
    }
    save.busy = true
    try {
      const frame = action === 'drain' ? undefined : snapshot(action.frame, maxData - save.bytes)
      const { file, identity } = await save.opening
      if (!identity || save.cleanup) throw new Error('WAV unavailable')
      if (frame) {
        await writeAt(file, frame, 44 + save.bytes)
        if (save.cleanup) throw new Error('WAV cancelled')
        save.bytes += frame.byteLength
        return
      }
      await writeAt(file, header(sampleRate, save.bytes), 0)
      await file.sync()
      await file.close()
      // Keep the last cancellation check and atomic handoff in the same event-loop turn.
      if (save.cleanup || signal.aborted) throw new Error('WAV cancelled')
      const entry = sibling(save.path, identity)
      if (entry && entry.size !== BigInt(44 + save.bytes)) throw new Error('Incomplete WAV')
      renameSync(save.path, target)
      release(save)
    } catch (error) {
      await cancel(save)
      throw error
    } finally {
      save.busy = false
    }
  }

  return {
    kind: 'file', stopTimeoutMs: 2000,
    /** Check RIFF bounds and availability without opening the destination. */
    supports: input => valid && !active && input.maxBytes <= maxData,
    /** Stage one whole frame at a time with the same lifetime signal for this utterance. */
    write: (id, frame, signal) => output(id, signal, { frame }),
    /** Sync and publish only after the source ends. */
    drain: (id, signal) => output(id, signal, 'drain'),
    /** Confirm only a matching discard or an already idle sink. */
    async abort(id) {
      if (!active) return true
      return active.id === id && cancel(active)
    },
  }
}
