import assert from 'node:assert/strict'
import { posix } from 'node:path'

const links = /(?:\]\(|^\[[^\]\n]+\]:\s+|\b(?:href|src)=["'])([^\s)#"']+)/gm

/** Check copied guides against the pin alone. The legacy branch may contain a different file at the same path. */
export function mirrorCheck(inputs) {
  const copied = new Set(inputs)
  for (const path of inputs) {
    for (let dir = posix.dirname(path); dir !== '.' && dir !== '/'; dir = posix.dirname(dir)) copied.add(dir)
  }
  return (source, text) => {
    for (const [, target] of text.matchAll(links)) {
      if (/^<?https?:\/\//i.test(target)) continue
      const path = posix.join(posix.dirname(source), decodeURIComponent(target)).replace(/\/$/, '')
      assert(copied.has(path), source + ' links outside the V1 snapshot to ' + target)
    }
  }
}
