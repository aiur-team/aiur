// GitHub as plain files, for the host's tests. Nothing here reaches the network.
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { existsSync, readFileSync, readdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { Refused, type GitHub } from './host.mts'

/** The published queue, as GitHub names it. */
export const queuePath = 'contents/docs/product-review/queue/queue.json'
/** Read one JSON file. */
export const load = (file: string) => JSON.parse(readFileSync(file, 'utf8'))
/** The exact bytes of the simulated queue. */
export const text = (remote: string) => readFileSync(join(remote, 'queue.json'), 'utf8')
/** What a test does before a read, before a write or after one. */
export type Hooks = { read?(path: string): void, write?(): void, written?(): void }

/** GitHub as files. A second process sees the same state. Each write is one line in `writes`. */
export function github(remote: string, hooks: Hooks = {}): GitHub {
  const sha = (value: string) => createHash('sha1').update(value).digest('hex')
  const comments = () => readdirSync(join(remote, 'lines')).filter(name => name.endsWith('.json')).map(name => load(join(remote, 'lines', name)))
  const requests = () => existsSync(join(remote, 'pulls.json')) ? load(join(remote, 'pulls.json')) as any[] : []
  const answers: [RegExp, (...parts: string[]) => unknown][] = [
    [/^issues\/comments\?sort=updated&direction=asc&per_page=100&since=(.+)$/, since => comments()
      .filter(row => row.updated_at >= decodeURIComponent(since))
      .sort((a, b) => a.updated_at < b.updated_at ? -1 : a.updated_at > b.updated_at ? 1 : a.id - b.id).slice(0, 100)],
    [/^issues\/(\d+)\/comments\?per_page=100&since=(.+)$/, (issue, since) => comments()
      .filter(row => row.issue_url.endsWith('/' + issue) && row.updated_at >= decodeURIComponent(since)).slice(0, 100)],
    [/^issues\/comments\/(\d+)$/, id => comments().find(row => row.id === Number(id))],
    [/^git\/ref\/heads\/v1$/, () => ({ object: { sha: readFileSync(join(remote, 'base'), 'utf8') } })],
    [/^contents\/docs\/product-review\/queue\/queue\.json\?ref=handoff%2Fv1-lead$/, () => ({ type: 'file', encoding: 'base64',
      content: Buffer.from(text(remote)).toString('base64'), sha: sha(text(remote)) })],
    [/^issues\/(\d+)$/, id => ({ number: Number(id), title: load(join(remote, 'queue.json')).donations[id]?.title, state: 'open', locked: false,
      body: 'Fixture', updated_at: '2026-12-20T13:10:30Z', labels: [{ name: 'donate:open' }, { name: 'priority:1' }], assignees: [] })],
    [/^issues\/\d+\/dependencies\/blocked_by\?per_page=100$/, () => []],
    [/^pulls\?state=open&base=v1&per_page=100$/, () => requests().filter(pr => pr.state === 'open')],
    [/^pulls\/(\d+)$/, id => requests().find(pr => pr.number === Number(id))],
    [/^pulls\/(\d+)\/files\?per_page=100$/, id => requests().find(pr => pr.number === Number(id)).files],
  ]
  return {
    get(path) {
      hooks.read?.(path)
      for (const [pattern, answer] of answers) {
        const match = pattern.exec(path)
        if (!match) continue
        const found = answer(...match.slice(1))
        if (found === undefined) throw new Refused(404, path)
        return structuredClone(found)
      }
      throw Error('unexpected endpoint ' + path)
    },
    publish(content, expected) {
      hooks.write?.()
      if (sha(text(remote)) !== expected) throw new Refused(409, queuePath)
      const next = Buffer.from(content, 'base64').toString('utf8')
      // Every test relies on this. Nothing but the claims may ever change, not even the order or format of the rest.
      assert.equal(next, JSON.stringify({ ...load(join(remote, 'queue.json')), claims: JSON.parse(next).claims }, null, 2) + '\n')
      writeFileSync(join(remote, 'queue.json'), next)
      writeFileSync(join(remote, 'writes'), 'x', { flag: 'a' })
      hooks.written?.()
    },
  }
}
