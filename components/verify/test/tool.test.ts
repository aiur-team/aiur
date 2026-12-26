import test from 'node:test'
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { cpSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { tmpdir } from 'node:os'

const script = join(import.meta.dirname, '../tools/check.mts')
const runAt = (target: string, ...args: string[]) => spawnSync(process.execPath, [target, ...args], {
  cwd: tmpdir(), env: {}, encoding: 'utf8',
})
const run = (...args: string[]) => runAt(script, ...args)

test('feature: find a reviewed model by issue without installing tools or trusting the working directory', () => {
  const offered = run('--list')
  assert.equal(offered.status, 0, offered.stderr)
  assert.match(offered.stdout, /\bBO-77\b/)
  const check = run('9340')
  assert.equal(check.status, 0, check.stderr)
  assert.match(check.stdout, /BO-77.*model/i)
  assert.match(check.stdout, /docs\/formal\/BO-77\.mts/)
  assert.match(check.stdout, /Named checks · node --test --test-isolation=none docs\/formal\/BO-77\.mts/)
  assert.match(check.stdout, /V1-77-A · assess/)
  assert.match(check.stdout, /Exclusions · .*chosen cases/)
  assert.match(check.stdout, /[a-f0-9]{64}/)
  assert.match(check.stdout, /[1-9][0-9]* passed/)
  assert.match(check.stdout, /Implementation.*unchecked/i)
})

test('a path, extra argument, held device or missing model never invokes an arbitrary checker', () => {
  for (const args of [['../other'], ['BO-70'], ['BO-71'], ['BO-77','--run'], ['--eval'], ['0'], ['catalog'],
    ['#BO-01'], ['V1-71-A'], ['#09061'], ['##9061']]) {
    const result = run(...args)
    assert.equal(result.status, 2, result.stderr)
    assert.doesNotMatch(result.stdout, /passed/)
  }
})

test('an unbound follow-up points to the original packet. A held device stays on hold', () => {
  for (const key of ['#9593', '9553']) {
    const unknown = run(key)
    assert.equal(unknown.status, 2)
    assert.match(unknown.stderr, /No model route.*original implementation ticket or packet/)
    assert.equal(unknown.stdout, '')
  }
  for (const key of ['BO-70', 'V1-71-A', '9318', '#9323']) {
    const held = run(key)
    assert.equal(held.status, 2)
    assert.match(held.stderr, /on hold/i)
    assert.equal(held.stdout, '')
  }
  const other = run('../untrusted-input')
  assert.equal(other.status, 2)
  assert.doesNotMatch(other.stderr, /untrusted-input/)
})

test('quoted issue, work packet and model name select the same reviewed bytes', () => {
  const owner = run('BO-01')
  assert.equal(owner.status, 0, owner.stderr)
  const byTicket = run('9061')
  assert.equal(byTicket.status, 0, byTicket.stderr)
  assert.match(byTicket.stdout, /V1-01-A · reserve and launch/)
  assert.doesNotMatch(byTicket.stdout, /V1-01-B/)
  for (const id of ['#9061', 'V1-01-A']) {
    const report = run(id)
    assert.equal(report.status, 0, report.stderr)
    assert.equal(report.stdout, byTicket.stdout)
    assert.equal(report.stdout.split('\n')[0], owner.stdout.split('\n')[0])
  }
})

test('one route resolves a cross-component handoff without accepting file paths', () => {
  const report = run('Resume')
  assert.equal(report.status, 0, report.stderr)
  assert.match(report.stdout, /Resume · reference model · sha256 /)
  assert.match(report.stdout, /docs\/formal\/flows\/Resume\.mts/)
  assert.equal(run('flows/Resume.mts').status, 2)
})

test('an unrelated brief can be absent, but missing routing data leaves a clean unverified result', t => {
  const root = join(import.meta.dirname, '../../..'), copy = mkdtempSync(join(tmpdir(), 'aiur verify '))
  t.after(() => rmSync(copy, { recursive: true, force: true }))
  const design = 'docs/research/2026-12-15-aiur-v1-component-review'
  const index = design + '/inventory.json', table = design + '/implementation/'
  const checker = 'components/verify/tools/check.mts'
  for (const file of [
    checker, 'components/verify/tools/models.mts', 'docs/formal/catalog.mts', 'docs/formal/Aiur.mts',
    index, table + 'graph.json', table + 'integration/groups.json', table + 'additions/login-profiles/component.json',
  ]) {
    mkdirSync(dirname(join(copy, file)), { recursive: true })
    cpSync(join(root, file), join(copy, file))
  }
  const invoke = (key: string) => runAt(join(copy, checker), key)
  const listed = invoke('--list')
  assert.equal(listed.status, 0, listed.stderr)
  assert.equal(listed.stdout.trim(), 'Aiur')
  assert.match(listed.stderr, /Partial checkout.*1 of 84/)
  const found = invoke('9422')
  assert.equal(found.status, 0, found.stderr)
  assert.match(found.stdout, /Aiur · reference model/)
  assert.match(found.stdout, /trusted V1 root/)
  assert.match(found.stdout, /whole model/i)
  const missing = invoke('9172')
  assert.equal(missing.status, 2)
  assert.match(missing.stderr, /BO-30 has no reviewed source/)
  assert.equal(invoke('9553').status, 2)
  for (const damaged of ['missing', 'malformed']) {
    if (damaged === 'missing') rmSync(join(copy, index))
    else writeFileSync(join(copy, index), 'invalid')
    const result = invoke('9422')
    assert.equal(result.status, 2)
    assert.equal(result.stdout, '')
    assert.match(result.stderr, /^Unverified.*catalog/i)
    assert.ok(!result.stderr.includes(copy))
  }
})
