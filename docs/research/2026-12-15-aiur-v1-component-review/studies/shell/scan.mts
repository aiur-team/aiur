// Counts tracked files. Read object IDs from the pinned tree, never execute its code.
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { readFileSync, writeFileSync } from 'node:fs'
import { resolve } from 'node:path'

const pins = JSON.parse(readFileSync(new URL('pins.json', import.meta.url), 'utf8')) as Record<string, string>
const git = (root: string, args: string[], input = '') =>
  execFileSync('git', ['-C', root, ...args], { input, maxBuffer: 128 * 1024 ** 2 })

function inventory(root: string, pin: string) {
  assert.match(pin, /^[a-f0-9]{40}$/)
  const tree = git(root, ['ls-tree', '-rlz', pin]).toString()
  return tree.split('\0').flatMap(record => {
    const match = /^100(?:644|755) blob (\w+) +(\d+)\t(.+)$/s.exec(record)
    return match ? [{ oid: match[1], bytes: Number(match[2]), path: match[3] }] : []
  })
}

function* files(root: string, pin: string) {
  const tree = inventory(root, pin)
  for (let start = 0; start < tree.length;) {
    const from = start
    let size = 0
    while (start < tree.length && size < 32 * 1024 ** 2) size += tree[start++].bytes
    const batch = tree.slice(from, start)
    const buf = git(root, ['cat-file', '--batch'], batch.map(f => f.oid + '\n').join(''))
    let offset = 0
    for (const { oid, bytes, path } of batch) {
      const end = buf.indexOf(10, offset)
      assert.equal(buf.toString('ascii', offset, end), oid + ' blob ' + bytes)
      offset = end + 1
      const data = buf.subarray(offset, offset + bytes)
      offset += bytes + 1
      if (!data.includes(0)) yield { oid, path, text: data.toString('utf8') }
    }
    assert.equal(offset, buf.length)
  }
}

const source = /\.(?:go|rs|exs?|[cm]?[jt]sx?|vue|svelte|py|rb|php|java|kts?|swift|m|mm|scala|[ch](?:pp|xx|c)?|lua|pl|ps1|cmd|bat|sql|zig|dart|erl|hs|clj|r|bzl)$/i
const excluded = /(?:^|\/)(?:vendor|third_party|node_modules|dist|coverage|generated|__generated__|out)\/|\.(?:min\.[cm]?js|pb\.go|d\.ts)$/i

function language(path: string, text: string) {
  const first = text.slice(0, 512).split(/\r?\n/, 1)[0]
  const match = /^#!\s*(?:\S*\/)?(?:env\s+(?:-S\s+)?(?:\S*\/)?)?([\w.-]+)(?:\s|$)/.exec(first)
  const exe = match?.[1]
  if (exe === 'bash') return 'bash'
  if (exe && /^(?:sh|dash|ash|zsh|ksh|bats)$/.test(exe)) return 'otherShell'
  if (exe && /^(?:node|bun|deno|ruby|perl|python[\d.]*)$/.test(exe)) return 'otherSource'
  if (/\.(?:sh|bash|bats|zsh|ksh)$/.test(path)) return 'unassignedShell'
  if (source.test(path)) return 'otherSource'
}

function location(path: string) {
  if (/(?:^|\/)(?:test[s]?|testdata|__tests__|fixtures?|spec|e2e|benchmark[s]?|smoke|ci|\.github|\.githooks)(?:\/|$)|(?:^|\/)(?:test|smoke)[-_]|[-_.](test|spec|tests)\./i.test(path)) return 'check'
  if (/(?:^|\/)(?:examples?|docs?|demos?|samples?)\//i.test(path)) return 'example'
  if (/(?:^|\/)(?:setup|install|bootstrap|uninstall|release|build)(?:[_.-][^/]*)?$|^(?:release|packaging\/scripts)\/|^\.codex\/worktree_init\.sh$/i.test(path)) return 'setup'
  if (/^(?:scripts|tools|eng|dev)\//.test(path)) return 'scripts'
  return 'remaining'
}

function measure(repo: string, pin: string, root: string) {
  const lines = { bash: 0, otherShell: 0, unassignedShell: 0, otherSource: 0 }
  const counts = { ...lines }
  const bashByPath = { check: 0, example: 0, setup: 0, scripts: 0, remaining: 0 }
  let nonSuffixBash = 0, bashMarkdown = 0, checkSource = 0
  const seen = new Set<string>()
  let uniqueBashLines = 0, uniqueSource = 0
  for (const { oid, path, text } of files(root, pin)) {
    if (excluded.test(path)) continue
    if (/\.md$/i.test(path) && /^\s*`{3,}bash\s*$/im.test(text)) bashMarkdown++
    const lang = language(path, text)
    if (!lang) continue
    const length = text ? text.split('\n').length - Number(text.endsWith('\n')) : 0
    if (!seen.has(oid)) {
      uniqueSource += length
      if (lang === 'bash') uniqueBashLines += length
      seen.add(oid)
    }
    if (location(path) === 'check') checkSource += length
    counts[lang]++
    lines[lang] += length
    if (lang === 'bash') {
      if (!/\.(sh|bash)$/.test(path)) nonSuffixBash++
      bashByPath[location(path)] += length
    }
    if (process.argv.includes('--list') && lang !== 'otherSource')
      console.log([repo, lang, length, location(path), path].join('\t'))
  }
  const total = Object.values(lines).reduce((a, b) => a + b)
  assert.equal(Object.values(bashByPath).reduce((a, b) => a + b), lines.bash)
  const pct = (n: number) => (100 * n / total).toFixed(2)
  return { repo, counts, lines, total, bashPct: pct(lines.bash), shellPct: pct(total - lines.otherSource),
    nonSuffixBash, bashByPath, bashMarkdown, checkSource,
    outsideChecksPct: (100 * (lines.bash - bashByPath.check) / (total - checkSource)).toFixed(2),
    uniqueBashLines, uniqueSource, uniquePct: (100 * uniqueBashLines / uniqueSource).toFixed(2) }
}

assert.equal(language('wrapper', '#!/usr/bin/env -S bash -e\n'), 'bash')
assert.equal(language('a.sh', '#!/bin/sh'), 'otherShell')
assert.equal(language('b.sh', 'source x\n'), 'unassignedShell')
assert.equal(language('demo.md', 'example\n#!/bin/bash'), undefined)
assert.equal(language('c.sh', '#!/bin/bash\r\n'), 'bash')
assert.equal(language('app', '#!/usr/bin/env -S bun --no-env-file'), 'otherSource')
const directory = process.argv[2]
assert(directory, 'Supply a directory containing the pinned Git repositories')
const results = Object.entries(pins).map(([repo, sha]) =>
  measure(repo, sha, resolve(directory, repo.split('/')[1])))
const file = new URL('counts.json', import.meta.url)
const snapshot = '[\n  ' + results.map(r => JSON.stringify(r)).join(',\n  ') + '\n]\n'
if (process.argv.includes('--write')) writeFileSync(file, snapshot)
else assert.equal(snapshot, readFileSync(file, 'utf8'), 'Counts differ')
