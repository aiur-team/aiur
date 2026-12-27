import { createHash } from 'node:crypto'
import type { Receipt } from './verify.ts'

/** Stored content and its full length, so that a broken download is not taken for changed bytes. */
export type StoredFile = { size: number, chunks: AsyncIterable<Uint8Array> }

/** Durable storage outside every worker tree. It gets the digest of the receipt, never a path from a worker. */
export type Storage = {
  /** The most bytes to read for one file. */
  maxBytes: number
  /** Resolve null only if this content is surely absent. Reject if the storage could not answer. */
  open(file: { repo: string, digest: string }): Promise<StoredFile | null>
}

/** The digest stays only if the bytes were read and match it. Otherwise the reason says why nobody knows. */
export type ArtifactReading = {
  receipt: Receipt
  unknown?: 'digest' | 'missing' | 'unreadable' | 'incomplete' | 'too large'
}

/**
 * Check that the stored bytes are the ones named by an authenticated upload receipt.
 * This confirms identity only. Producer, kind and result stay as the receipt says, whatever the content claims.
 * @param upload - A receipt from a trusted source, with a digest such as `sha256:` and 64 lowercase hex digits.
 * @returns `invalidEvidence` if the complete stored content has another digest. Otherwise a receipt for `verify`.
 */
export async function readEvidence(upload: Receipt, storage: Storage): Promise<ArtifactReading | 'invalidEvidence'> {
  // Copy first. The caller can change its object while the storage answers, and other fields are not evidence.
  const { repo, sha, kind, context, producer, attempt, result, order, pr, scopeHash, policyRev, checkRef, digest } = upload
  const receipt: Receipt = { repo, sha, kind, context, producer, attempt, result, order, pr, scopeHash, policyRev, checkRef }
  if (typeof digest !== 'string' || !/^sha256:[0-9a-f]{64}$/.test(digest)) return { receipt, unknown: 'digest' }

  const hash = createHash('sha256')
  let read = 0, size: number
  try {
    const file = await storage.open({ repo, digest })
    if (file === null) return { receipt, unknown: 'missing' }
    size = file.size
    if (!Number.isSafeInteger(size) || size < 0) return { receipt, unknown: 'unreadable' }
    if (!(size <= storage.maxBytes)) return { receipt, unknown: 'too large' }
    for await (const chunk of file.chunks) {
      if (!(chunk instanceof Uint8Array)) return { receipt, unknown: 'unreadable' }
      read += chunk.byteLength
      if (read > size) return { receipt, unknown: 'unreadable' }
      hash.update(chunk)
    }
  } catch {
    return { receipt, unknown: 'unreadable' }
  }
  if (read < size) return { receipt, unknown: 'incomplete' }
  return 'sha256:' + hash.digest('hex') === digest ? { receipt: { ...receipt, digest } } : 'invalidEvidence'
}
