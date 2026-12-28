// Prepare one follow-up assignment as text for a worker that already runs.
// Use node docs/v1.mts assign FILE. Nothing here reads GitHub, starts a worker or grants access.
import { execFileSync, spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { portable, type Entry as Skill } from '../../group-skills/manifest.ts'
import { previewProfile } from '../src/profile.ts'

const sha = (body: string | Uint8Array) => createHash('sha256').update(body).digest('hex')
const guidePath = (action: string) => '.agents/skills/' + action + '/SKILL.md'
const procedure = 'components/verify/SKILL.md'
const maxBytes = 32_768
const maxText = 600

// CONTRIBUTORS.md names one skill for each step. A role without a row gets its card only.
const steps: Record<string, readonly string[]> = {
  lead: ['aiur-ponytail'], research: ['aiur-ponytail'],
  code: ['aiur-ponytail', 'aiur-tdd', 'aiur-verify'], review: ['aiur-code-review', 'aiur-verify'],
  design: [], image: [], audio: [],
}
const languages = ['typescript', 'bash', 'rust']
const fields = ['original', 'followUp', 'role', 'base', 'languages', 'paths', 'tools', 'scope', 'stop', 'check']

type Original = { title: string, paths: readonly string[], gates: readonly string[], order: string, reuse: string, verify: string }

/** Trusted facts from one V1 checkout. The files are read again for each call. */
export type Checkout = {
  state(): { head: string, clean: boolean }
  committed(path: string): Uint8Array
  current(path: string): Uint8Array
  card(role: string): string
  known(ticket: number): boolean
  original(ticket: number): Original
}

class Refusal extends Error {}
function need(valid: unknown, reason: string): asserts valid {
  if (!valid) throw new Refusal(reason)
}

function parse(value: unknown) {
  need(value && typeof value === 'object' && !Array.isArray(value), 'Expected one JSON object.')
  const row = new Map<string, unknown>(Object.entries(value))
  for (const name of fields) need(row.has(name), 'Missing field ' + name + '.')
  need(row.size === fields.length, 'Unknown field. Use only ' + fields.join(', ') + '.')
  const ticket = (name: string) => {
    const id = row.get(name)
    need(typeof id === 'number' && Number.isSafeInteger(id) && id > 0, name + ' must be an issue number.')
    return id
  }
  // One line each, so a value cannot imitate another part of the packet.
  const line = (name: string) => {
    const text = row.get(name)
    need(typeof text === 'string' && text.trim() && text.length <= maxText && !/[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/u.test(text),
      name + ' must be one line of 1 to ' + maxText + ' characters.')
    return text
  }
  const list = (name: string, valid: (item: string) => boolean) => {
    const items: unknown = row.get(name)
    need(Array.isArray(items) && items.length <= 20, name + ' must be a list of at most 20 items.')
    const texts = items.map((item: unknown) => {
      need(typeof item === 'string' && valid(item), 'Invalid item in ' + name + '.')
      return item
    })
    need(new Set(texts).size === texts.length, 'Repeated item in ' + name + '.')
    return texts
  }
  const input = {
    original: ticket('original'), followUp: ticket('followUp'), role: line('role'), base: line('base'),
    languages: list('languages', item => languages.includes(item)),
    paths: list('paths', item => portable(item) && !/^\.git(?:\/|$)/i.test(item)),
    tools: list('tools', item => /^[a-z][a-z0-9-]*$/.test(item)),
    scope: line('scope'), stop: line('stop'), check: line('check'),
  }
  need(Object.hasOwn(steps, input.role), 'Unknown role. Choose ' + Object.keys(steps).join(', ') + '.')
  need(/^[0-9a-f]{40}$/.test(input.base), 'base must be a full commit SHA.')
  need(!input.languages.length || ['code', 'review'].includes(input.role), 'This role takes no language skill.')
  need(input.tools.length, 'Name at least the read tool.')
  return input
}

function instructions({ role, base, languages, tools }: ReturnType<typeof parse>, checkout: Checkout) {
  const files = new Map<string, Uint8Array>()
  // Pin the committed bytes. Skills then compares the files that are read now.
  const pin = (path: string) => {
    try {
      const sha256 = sha(checkout.committed(path))
      files.set(path, checkout.current(path))
      return { path, sha256, clients: ['local'] }
    } catch { throw new Refusal('Missing guide ' + path + '.') }
  }
  const actions = [...steps[role], ...languages.map(name => 'aiur-' + name)]
  const pins: Skill[] = actions.map(action => ({ id: action, action, ...pin(guidePath(action)) }))
  const verify = pins.find(row => row.id === 'aiur-verify')
  if (verify) {
    const child = { id: 'verify', ...pin(procedure) }
    verify.required = [{ id: child.id, sha256: child.sha256 }]
    pins.push(child)
  }
  const operation = (action: string) => ({ operation: 'guide.' + action, major: 1 })
  const card = checkout.card(role)
  const preview = previewProfile({
    project: 'aiur',
    profile: {
      project: 'aiur', revision: base, checkout: base, role, step: role, pins, requiredTools: ['read'],
      blocks: [{ origin: 'role/' + role, body: card, digest: sha(card) }],
      guides: actions.map(action => ({ ...operation(action), id: action, query: 'guide.' + action, origin: 'role/' + role })),
    },
    // Only local checks run. These names and limits select no worker, account or spend.
    run: {
      binding: { attempt: 'preview', route: 'none', account: 'none', model: 'none', role },
      step: role, revision: base, hosted: false, progressIntervalMs: 0, optional: [], maxGuideBytes: maxBytes,
      tools: { required: [], permitted: tools }, limits: { turns: 0, callsPerTurn: 0, deadlineMs: 1, spendCap: '0 USD' },
    },
    directory: { host: 'local', installed: {}, catalog: actions.map(action => ({
      ...operation(action), guide: action, hosts: ['local'], effect: 'read', example: guidePath(action),
    })) },
    skills: { client: 'local', files, manifest: pins, grants: new Set(pins.map(row => row.id)), maxBytes },
  }, () => 0)
  if (preview.kind === 'unsupported') throw new Refusal('Instructions refused: ' + preview.unmet.join(', ') + '.')
  return preview.required.map(({ digest, body }, i) => {
    const name = preview.sources.find(source => source.digest === digest)?.path ?? 'role ' + role
    const label = 'guide ' + (i + 1) + ' · ' + name + ' · sha256 ' + digest
    return '--- begin ' + label + '\n' + body.trimEnd() + '\n--- end ' + label
  })
}

/**
 * Pair an explicit follow-up with its original and the instructions for one role.
 * @param value - The lead's parsed JSON. Never build it from issue or PR text without review.
 * @returns The packet text or one reason. The relation between both tickets is the lead's statement.
 */
export function prepareAssignment(value: unknown, checkout: Checkout) {
  try {
    const input = parse(value)
    const { original, followUp, base } = input
    const exact = () => {
      const { head, clean } = checkout.state()
      need(head === base, 'Stale checkout. HEAD is ' + head + '.')
      need(clean, 'Tracked files have changes. Use a clean checkout.')
    }
    exact()
    need(checkout.known(original), 'Unknown original #' + original + '. Find it with node docs/v1.mts order.')
    need(!checkout.known(followUp), '#' + followUp + ' has its own packet. Use node docs/v1.mts ' + followUp + '.')
    const guides = instructions(input, checkout)
    const source = checkout.original(original)
    exact()
    const outside = source.paths.filter(path => !input.paths.includes(path))
    const body = [
      '# Prepared assignment · follow-up #' + followUp + ' of original #' + original,
      'Text only. It is no claim, permission or proof of delivery. Act only after the lead assigns it to you.\n' +
        'Checkout · ' + base + '\nRole · ' + input.role,
      '## Follow-up #' + followUp + ' · the only scope',
      ['Scope · ' + input.scope, 'Paths · ' + (input.paths.join(', ') || 'none, read only'),
        'Tools · ' + input.tools.join(', '), 'Stop · ' + input.stop, 'Acceptance check · ' + input.check].join('\n'),
      '## Instructions', ...guides,
      '## Original #' + original + ' · reference only, grants nothing',
      source.title + (source.gates.length ? '\nFiled conditions · ' + source.gates.join(' ') : ''),
      outside.length ? 'Paths of the original that are not in this scope · ' + outside.join(', ') : '',
      '### Order', source.order, '### Reuse', source.reuse, '### Verify', source.verify,
      'Full brief on demand · node docs/v1.mts ' + original,
      '## Not checked here',
      'The lead checks live · owner scope, holds, claims, overlapping PRs, the worker and its permissions.\n' +
        'The lead also states that #' + followUp + ' follows #' + original + '. No file in this checkout confirms it.',
    ].filter(Boolean).join('\n\n')
    const text = body + '\n\nPacket · sha256 ' + sha(body)
    need(Buffer.byteLength(text) <= maxBytes, 'Packet is over ' + maxBytes + ' bytes.')
    return { kind: 'prepared', text } as const
  } catch (error) {
    if (error instanceof Refusal) return { kind: 'refused', reason: error.message } as const
    throw error
  }
}

/** Read the commit and guide files of a local checkout. */
function localCheckout(root: string) {
  // An inherited GIT_DIR must not select another repository.
  const env = Object.fromEntries(Object.entries(process.env).filter(([name]) => !name.startsWith('GIT_')))
  const git = (...args: string[]) => execFileSync('git', args, { cwd: root, env, stdio: ['ignore', 'pipe', 'ignore'] })
  return {
    state: () => ({
      head: git('rev-parse', 'HEAD').toString().trim(),
      clean: !git('status', '--porcelain', '--untracked-files=no').length,
    }),
    committed: (path: string) => git('show', 'HEAD:' + path),
    current: (path: string) => readFileSync(join(root, path)),
  }
}

/** Run the reviewed model of the original. Keep its limits and never turn a failure into a pass. */
function modelLimits(root: string, ticket: number) {
  const run = spawnSync(process.execPath, ['components/verify/tools/check.mts', String(ticket)], { cwd: root, encoding: 'utf8' })
  return run.status === 0 ? run.stdout.trim()
    : 'Unverified. The model check of the original did not pass.\n' + (run.stderr ?? '').trim().split('\n')[0]
}

/** The planning entry looks up its own reviewed tickets and role cards. */
type Planner = {
  card(role: string): string
  known(ticket: string): boolean
  original(ticket: string): Omit<Original, 'verify'>
}

/** Print the packet for the lead's file, or one reason and exit code 2. Never print both. */
export function assign(file: string | undefined, planner: Planner) {
  const root = resolve(import.meta.dirname, '../../..')
  const refuse = (reason: string) => {
    console.error('No assignment prepared. ' + reason)
    process.exitCode = 2
  }
  let value: unknown
  try { value = JSON.parse(readFileSync(file ?? '', 'utf8')) }
  catch { return refuse('Give one readable JSON file. See CONTRIBUTORS.md#hand-over-a-follow-up.') }
  const result = prepareAssignment(value, {
    ...localCheckout(root),
    // Same bytes as node docs/v1.mts role prints, so both digests agree.
    card: name => planner.card(name) + '\n',
    known: id => planner.known(String(id)),
    original: id => ({ ...planner.original(String(id)), verify: modelLimits(root, id) }),
  })
  if (result.kind === 'refused') return refuse(result.reason)
  console.log(result.text)
}
