import assert from 'node:assert/strict'
import childProcess from 'node:child_process'
import test from 'node:test'
import { classify, review } from '../scripts/review-pr.mjs'

const repo = { id: 1241902373, full_name: 'aiur-team/aiur', fork: false }
const files = [{ filename: 'docs/guide.md', status: 'modified' }]
const pull = (overrides = {}) => ({
  number: 12, state: 'open', title: 'Guide', labels: [], body: null, auto_merge: null,
  user: { type: 'User', id: 1020682 },
  base: { repo, sha: 'b'.repeat(40), ref: 'release/next' },
  head: { repo, sha: 'a'.repeat(40), ref: 'guide' },
  changed_files: 1, ...overrides
})

test('only the two known numeric IDs on an internal branch can take ordinary review', () => {
  for (const id of [1020682, 257914776]) {
    const result = classify(pull({ user: { type: 'User', id } }), files)
    assert.equal(result.scrutiny, 'ordinary')
    assert.equal(result.automaticApproval, false)
    assert.equal(result.automaticMerge, false)
    assert.equal(result.requires, 'human-owner-on-current-base-and-head')
  }
  for (const user of [null, {}, { id: '1020682' }, { id: 999, login: 'its-everdred', type: 'User' }]) {
    const pr = pull({ user, author_association: 'OWNER', draft: true })
    assert.equal(classify(pr, files).scrutiny, 'highest')
  }
})

test('fork, deleted origin and Donate indicators override internal identity', () => {
  const head = pull().head
  for (const changes of [
    { head: { ...head, repo: { ...repo, id: 42, fork: true } } },
    { head: { ...head, repo: null } }, { head: { ...head, ref: '' } },
    { head: { ...head, ref: 'Donate/12' } }, { title: '[DONATE] Hello' },
    { body: 'Submitted via Aiur Donate' }, { labels: [{ name: 'donate:open' }] }
  ]) assert.equal(classify(pull(changes), files).scrutiny, 'highest')
})

test('rename sources, incomplete coverage and auto-merge are visible without exposing text', () => {
  const hidden = 'DO_NOT_PRINT'
  const pr = pull({ title: hidden, body: hidden, auto_merge: { commit_message: hidden }, changed_files: 3001 })
  const result = classify(pr, [{ status: 'renamed', filename: hidden, previous_filename: '.github/workflows/' + hidden, patch: hidden }])
  assert.equal(result.autoMerge, 'enabled')
  assert.equal(result.scrutiny, 'highest')
  assert.equal(result.filesComplete, false)
  assert.ok(result.sensitive.includes('automation'))
  assert.doesNotMatch(JSON.stringify(result), /DO_NOT_PRINT/)
  for (const filename of ['AGENTS.md', 'scripts/check.mjs', 'foo/package-lock.json', '.env', 'CODEOWNERS'])
    assert.ok(classify(pull(), [{ filename }]).sensitive.length)
  assert.equal(classify(pull(), [{ filename: 'moved', status: 'renamed' }]).filesComplete, false)
  assert.equal(classify(pull({ changed_files: 2 }), [...files, ...files]).filesComplete, false)
})

test('the all-branch scan pages open PRs and files, then rereads each revision', () => {
  const seen = []
  const result = review(['list'], path => {
    seen.push(path)
    assert.match(path, /^repos\/aiur-team\/aiur\/pulls[/?]/)
    assert.doesNotMatch(path, /base=/)
    if (path.includes('state=open')) return path.endsWith('page=1')
      ? Array.from({ length: 100 }, (_, i) => i + 1) : [101]
    if (path.includes('/files?')) return path.endsWith('page=2')
      ? [{ filename: 'CODEOWNERS', status: 'added' }]
      : Array.from({ length: 100 }, (_, i) => ({ filename: 'docs/' + i, status: 'modified' }))
    return pull({ number: Number(path.split('/').at(-1)), changed_files: 101 })
  })
  assert.equal(result.length, 101)
  assert.ok(result.every(r => r.filesComplete && r.sensitive.length && r.target === 'other'))
  assert.equal(seen.filter(p => p.endsWith('/101')).length, 2)
})

test('the CLI uses pinned GETs and filters out patches at the gh boundary', t => {
  const calls = []
  t.mock.method(childProcess, 'execFileSync', (command, args, options) => {
    calls.push({ command, args, options })
    return JSON.stringify(args[5].includes('state=open') ? [12] : args[5].includes('/files?') ? files : pull())
  })
  const [result] = review([])
  assert.equal(result.head, pull().head.sha)
  assert.equal(result.base, pull().base.sha)
  assert.equal(calls.length, 4)
  for (const { command, args, options } of calls) {
    assert.equal(command, 'gh')
    assert.deepEqual(args.slice(0, 5), ['api', '--hostname', 'github.com', '--method', 'GET'])
    assert.match(args[5], /^repos\/aiur-team\/aiur\/pulls[/?]/)
    assert.deepEqual(options.stdio, ['ignore', 'pipe', 'ignore'])
  }
  assert.deepEqual(calls[2].args.slice(6), ['--jq', 'map({filename,previous_filename,status})'])
})

test('missing pages or provider errors fail closed and retain known auto-merge warnings', () => {
  const [r] = review(['12'], path => {
    if (path.includes('/files?')) throw Error('DO_NOT_PRINT')
    return pull({ auto_merge: {} })
  })
  assert.equal(r.scrutiny, 'highest')
  assert.equal(r.filesComplete, false)
  assert.equal(r.autoMerge, 'enabled')
  assert.doesNotMatch(JSON.stringify(r), /DO_NOT_PRINT/)
  assert.throws(() => review([], () => [1, 1]), /unstable/)
  assert.throws(() => review([], () => ['9/test']), /Invalid/)
})

test('refuse unsafe arguments before any request and withhold results for moved or mismatched PRs', () => {
  for (const args of [['0'], ['1?x'], ['--help'], ['1', '2'], ['9999999999999999999']])
    assert.throws(() => review(args, () => assert.fail('unexpected read')), /Usage/)
  for (const next of [
    { state: 'closed' }, { number: 13 }, { head: { ...pull().head, sha: 'c'.repeat(40) } },
    { head: { ...pull().head, sha: 'INJECT' } }, { user: { id: 257914776 } },
    { base: { ...pull().base, ref: 'main' } }, { base: { ...pull().base, repo: { ...repo, id: 19 } } }
  ]) {
    let reads = 0
    const [result] = review(['12'], path => path.includes('/files?') ? files : pull(reads++ ? next : {}))
    assert.equal(result.scrutiny, 'highest')
    assert.equal(result.filesComplete, false)
    assert.equal(result.head, null)
  }
})
