// Prepare one follow-up or approved original as text for a worker that already runs.
// Use node docs/v1.mts assign FILE. Nothing here reads GitHub, starts a worker or grants access.
import { execFileSync, spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { readFileSync, statSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { portable, type Entry as Skill } from '../../group-skills/manifest.ts'
import { previewProfile } from '../src/profile.ts'

const sha = (body: string | Uint8Array) => createHash('sha256').update(body).digest('hex')
const guidePath = (action: string) => '.agents/skills/' + action + '/SKILL.md'
const procedure = 'components/verify/SKILL.md'
const maxBytes = 32_768
const maxText = 600

// CONTRIBUTING.md#engineering-skills names one skill for each step. A role without a row gets its card only.
const steps: Record<string, readonly string[]> = {
  lead: ['aiur-ponytail'], research: ['aiur-ponytail'],
  code: ['aiur-ponytail', 'aiur-tdd', 'aiur-verify'], review: ['aiur-code-review', 'aiur-verify'],
  design: [], image: [], audio: [],
}
const languages = ['typescript', 'bash', 'rust']
const tools = ['read', 'edit', 'test']
// A guide of any role or language has one fixed path. Naming it can never select another file.
const fixed = new Set([...Object.values(steps).flat(), ...languages.map(name => 'aiur-' + name)])
const fields = ['original', 'followUp', 'role', 'base', 'languages', 'paths', 'tools', 'scope', 'stop', 'check']

type Original = { title: string, paths: readonly string[], gates: readonly string[], order: string, reuse: string
  source?: string
  /** Read a supplied verdict or run the local model once the catalog admits this scope. */
  verify: string | (() => string)
  /** True only if the catalog lets a maintainer take this original itself. Anything else refuses. */
  direct?: boolean }

/** Trusted facts from one V1 checkout. The files are read again for each call. */
export type Checkout = {
  /** Clean means that every tracked file has the bytes of HEAD, whatever the index says. */
  state(): { head: string, clean: boolean }
  committed(base: string, path: string): Uint8Array
  current(path: string): Uint8Array
  /** The path of every SKILL.md in this commit under .agents/skills or components. An untracked file, a folder or a link is none. */
  guides(base: string): readonly string[]
  folder(path: string): boolean
  card(role: string): string
  /** Whether this ticket has any packet of its own, including optional account work. */
  known(ticket: number): boolean
  /** Only a ticket in the implementation graph can be an original. */
  original(ticket: number): Original | undefined
  /** Separate reference only. The lead must confirm its exact mandate and scope at handoff. */
  standalone?(ticket: number, followUp: number, reference: unknown): Original | undefined
}

class Refusal extends Error {}
function need(valid: unknown, reason: string): asserts valid {
  if (!valid) throw new Refusal(reason)
}

function parse(value: unknown) {
  need(value && typeof value === 'object' && !Array.isArray(value), 'Expected one JSON object.')
  const row = new Map<string, unknown>(Object.entries(value))
  for (const name of fields) need(row.has(name), 'Missing field ' + name + '.')
  const explicit = row.has('standalone'), named = row.has('guides')
  need(row.size === fields.length + Number(explicit) + Number(named), 'Unknown field. Use only ' + fields.join(', ') + ' and optional guides or standalone.')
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
    explicit, reference: row.get('standalone'),
    original: ticket('original'), followUp: ticket('followUp'), role: line('role'), base: line('base'),
    languages: list('languages', item => languages.includes(item)),
    paths: list('paths', item => portable(item) && !/^\.git(?:\/|$)/i.test(item)),
    tools: list('tools', item => tools.includes(item)),
    // Skills takes only actions that start with aiur-. So the general guide called just aiur cannot be named here.
    guides: named ? list('guides', item => item.length <= 64 && /^aiur(?:-[a-z0-9]+)+$/.test(item)) : [],
    scope: line('scope'), stop: line('stop'), check: line('check'),
  }
  need(Object.hasOwn(steps, input.role), 'Unknown role. Choose ' + Object.keys(steps).join(', ') + '.')
  need(/^[0-9a-f]{40}$/.test(input.base), 'base must be a full commit SHA.')
  need(!input.languages.length || ['code', 'review'].includes(input.role), 'This role takes no language skill.')
  need(input.tools.includes('read'), 'tools must include read.')
  need(input.tools.length === 1 || (input.paths.length && input.role !== 'review'),
    'A review or an assignment without paths is read only. Use only the read tool.')
  return input
}

/** Find each named guide by the name in its committed header. Local skills come first. Nothing is left out or replaced silently. */
function findGuides({ base, role, guides: names }: ReturnType<typeof parse>, checkout: Checkout) {
  const found = new Map<string, { path: string, bytes: number }>()
  if (!names.length) return found
  const files = checkout.guides(base).map(path => {
    let body: Buffer
    try { body = Buffer.from(checkout.committed(base, path)) } catch { throw new Refusal('Cannot read guide ' + path + '.') }
    const header = /^---\n([\s\S]*?)\n---\n/.exec(body.toString())?.[1]
    return { path, bytes: body.length, sha256: sha(body), name: header?.match(/^name: (\S+)$/m)?.[1] }
  })
  // Two files have this name on purpose. The short guide only points to the procedure, so neither may stand in for the other.
  // A role can bring Verify without naming it. Then the same file twice would count as one.
  const verify = [guidePath('aiur-verify'), procedure].map(path => ({ path, row: files.find(row => row.path === path && row.name === 'aiur-verify') }))
  if (names.includes('aiur-verify') || steps[role].includes('aiur-verify')) {
    const missing = verify.filter(({ row }) => !row).map(({ path }) => path)
    need(!missing.length, 'Guide aiur-verify needs two files with that name. Missing ' + missing.join(' and ') + '.')
    need(verify[0].row?.sha256 !== verify[1].row?.sha256, 'Guide aiur-verify needs two different files. ' + verify.map(({ path }) => path).join(' and ') + ' are the same.')
  }
  for (const name of names) {
    const rows = files.filter(row => row.name === name), own = rows.filter(row => row.path === guidePath(name))
    const matches = own.length ? own : rows, [match] = matches
    need(match, 'Unknown guide ' + name + '. No regular SKILL.md in this commit has that name.')
    need(matches.length === 1, 'Ambiguous guide ' + name + '. Found ' + matches.map(row => row.path).join(', ') + '.')
    need(own.length || (!fixed.has(name) && match.path.startsWith('components/')),
      'Guide ' + name + ' must be ' + guidePath(name) + (fixed.has(name) ? '' : ' or under components') + '. Found ' + match.path + '.')
    // Verify brings its procedure, so its size counts too.
    found.set(name, { path: match.path, bytes: match.bytes + (name === 'aiur-verify' ? verify[1].row?.bytes ?? 0 : 0) })
  }
  return found
}

function instructions({ role, base, languages, tools }: ReturnType<typeof parse>, named: ReturnType<typeof findGuides>, checkout: Checkout, sizes: string) {
  const files = new Map<string, Uint8Array>()
  // Pin the committed bytes. Skills then compares the files that are read now.
  const pin = (path: string) => {
    try {
      const sha256 = sha(checkout.committed(base, path))
      files.set(path, checkout.current(path))
      return { path, sha256, clients: ['local'] }
    } catch { throw new Refusal('Missing guide ' + path + '.') }
  }
  // A named guide that the role already brings stays where it is, once.
  const actions = [...new Set([...steps[role], ...languages.map(name => 'aiur-' + name), ...named.keys()])]
  const source = (action: string) => named.get(action)?.path ?? guidePath(action)
  const pins: Skill[] = actions.map(action => ({ id: action, action, ...pin(source(action)) }))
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
      ...operation(action), guide: action, hosts: ['local'], effect: 'read', example: source(action),
    })) },
    skills: { client: 'local', files, manifest: pins, grants: new Set(pins.map(row => row.id)), maxBytes },
  }, () => 0)
  if (preview.kind === 'unsupported') {
    need(!sizes || !preview.unmet.some(reason => /^(?:overflow|guide size)/.test(reason)), 'Instructions are over ' + maxBytes + ' bytes.' + sizes)
    throw new Refusal('Instructions refused: ' + preview.unmet.join(', ') + '.')
  }
  return preview.required.map(({ digest, body }, i) => {
    const name = preview.sources.find(source => source.digest === digest)?.path ?? 'role ' + role
    const label = 'guide ' + (i + 1) + ' · ' + name + ' · sha256 ' + digest
    return '--- begin ' + label + '\n' + body.trimEnd() + '\n--- end ' + label
  })
}

/**
 * Pair an explicit follow-up with its original and the instructions for one role.
 * Name the same ticket twice to prepare an original itself, inside its own planned files.
 * @param value - The lead's parsed JSON. Never build it from issue or PR text without review.
 * @returns The packet text or one reason. The relation between both tickets is the lead's statement.
 */
export function prepareAssignment(value: unknown, checkout: Checkout) {
  try {
    const input = parse(value)
    const { original, followUp, base } = input
    const own = followUp === original
    const exact = () => {
      const { head, clean } = checkout.state()
      need(head === base, 'Stale checkout. HEAD is ' + head + '.')
      need(clean, 'Tracked files have changes. Use a clean checkout.')
    }
    exact()
    const folder = input.paths.find(path => checkout.folder(path))
    need(!folder, 'Name single files. This path is a folder: ' + folder + '.')
    const source = input.explicit ? checkout.standalone?.(original, followUp, input.reference) : checkout.original(original)
    if (input.explicit) {
      need(!own && input.role === 'code' && source?.source, 'Invalid standalone follow-up or source.')
      try {
        const bytes = checkout.committed(base, source.source)
        need(bytes.length > 0 && sha(bytes) === sha(checkout.current(source.source)), 'Missing standalone specification.')
      } catch { throw new Refusal('Missing or changed standalone specification.') }
    }
    need(source, 'Unknown original #' + original + '. Find it with node docs/v1.mts order.')
    if (own) {
      need(source.direct === true, 'Original #' + original + ' needs separate owner direction.')
      const extra = input.paths.find(path => !source.paths.includes(path))
      need(!extra, 'Outside original #' + original + ': ' + extra + '.')
    } else need(!checkout.known(followUp), '#' + followUp + ' has its own packet. Use node docs/v1.mts ' + followUp + '.')
    const named = findGuides(input, checkout)
    const { verify } = source
    const verdict = typeof verify === 'function' ? verify() : verify
    if (input.explicit) need(verdict.trim() && !verdict.startsWith('Unverified.'), 'Standalone verification unavailable.')
    // Say which named guides take the space, so the lead can choose.
    const sizes = named.size ? ' Named guides · ' + [...named].map(([name, { bytes }]) => name + ' ' + bytes + ' bytes').join(', ') + '.' : ''
    const guides = instructions(input, named, checkout, sizes)
    exact()
    const outside = source.paths.filter(path => !input.paths.includes(path))
    const gates = source.gates.length ? 'Filed conditions · ' + source.gates.join(' ') : ''
    const body = [
      '# Prepared assignment · ' + (own ? '' : 'follow-up #' + followUp + ' of ') + 'original #' + original,
      'Text only. It is no claim, permission or proof of delivery. Act only after the lead assigns it to you.\n' +
        'Checkout · ' + base + '\nRole · ' + input.role,
      '## ' + (own ? 'Original' : 'Follow-up') + ' #' + followUp + ' · the only scope',
      ['Scope · ' + input.scope, 'Paths · ' + (input.paths.join(', ') || 'none') + (input.tools.length === 1 ? ' · read only' : ''),
        'Tools · ' + input.tools.join(', '), 'Stop · ' + input.stop, 'Acceptance check · ' + input.check,
        ...(own && gates ? [gates + ' The lead confirms each one before assigning.'] : [])].join('\n'),
      '## Instructions', ...guides,
      named.size ? 'Named by the lead · ' + [...named.keys()].join(', ') + '. A file that a guide links to is not included, unless it appears above. ' +
        'A guide grants no tool, path or permission.' : '',
      '## Original #' + original + ' · reference only, grants nothing',
      source.title + (gates && !own ? '\n' + gates : ''),
      outside.length ? 'Paths of the original that are not in this scope · ' + outside.join(', ') : '',
      '### Order', source.order, '### Reuse', source.reuse, '### Verify', verdict,
      input.explicit ? '' : 'Full brief on demand · node docs/v1.mts ' + original,
      '## Not checked here',
      'The lead checks live · owner scope, holds, claims, overlapping PRs, the worker and its permissions.\n' +
        (own ? 'The lead also states that the owner approved work on #' + original : 'The lead also states that #' + followUp + ' follows #' + original) +
        '. No file in this checkout confirms it.',
    ].filter(Boolean).join('\n\n')
    const text = body + '\n\nPacket · sha256 ' + sha(body)
    need(Buffer.byteLength(text) <= maxBytes, 'Packet is over ' + maxBytes + ' bytes.' + sizes)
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
  const git = (args: string[], input = '') => execFileSync('git', args, { cwd: root, env, input, maxBuffer: 1e7, stdio: ['pipe', 'pipe', 'ignore'] })
  // Index flags can hide an edit from git status. Compare the bytes on disk before any of them runs.
  const unchanged = (head: string) => {
    const rows = git(['ls-tree', '-r', '-z', head]).toString().split('\0').filter(Boolean).map(row => {
      const [meta, path] = row.split('\t')
      return { path, id: meta.split(' ')[2] }
    })
    try {
      const ids = git(['hash-object', '--no-filters', '--stdin-paths'], rows.map(row => row.path + '\n').join('')).toString().trim().split('\n')
      return ids.length === rows.length && rows.every((row, i) => row.id === ids[i])
    } catch { return false }
  }
  return {
    state() {
      const head = git(['rev-parse', 'HEAD']).toString().trim()
      return { head, clean: unchanged(head) }
    },
    committed: (base: string, path: string) => git(['show', base + ':' + path]),
    current: (path: string) => readFileSync(join(root, path)),
    // Mode 100 is a regular file. Git can check out a link as a plain file with the same bytes.
    guides: (base: string) => git(['ls-tree', '-r', '-z', base, '--', '.agents/skills', 'components']).toString().split('\0')
      .filter(row => row.startsWith('100') && row.endsWith('/SKILL.md')).map(row => row.split('\t')[1]),
    folder: (path: string) => !!statSync(join(root, path), { throwIfNoEntry: false })?.isDirectory(),
  }
}

/** Run the reviewed model of the original. Keep its limits and never turn a failure into a pass. */
function modelLimits(root: string, ticket: number) {
  const run = spawnSync(process.execPath, ['components/verify/tools/check.mts', String(ticket)], { cwd: root, encoding: 'utf8' })
  // A crash trace holds local paths. Keep only the checker's own reason, so the packet stays reproducible.
  const reason = (run.stderr ?? '').split('\n').find(line => line.startsWith('Unverified. '))
  return run.status === 0 ? run.stdout.trim()
    : ['Unverified. The model check of the original did not pass.', reason].filter(Boolean).join('\n')
}

/** The planning entry looks up its own reviewed tickets and role cards. */
type Planner = {
  card(role: string): string
  known(ticket: string): boolean
  original(ticket: string): Omit<Original, 'verify'> | undefined
  standalone(ticket: string, followUp: number, reference: unknown): Omit<Original, 'verify'> | undefined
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
  catch { return refuse('Give one readable JSON file. See CONTRIBUTING.md#hand-over-a-follow-up.') }
  const result = prepareAssignment(value, {
    ...localCheckout(root),
    // Same bytes as node docs/v1.mts role prints, so both digests agree.
    card: name => planner.card(name) + '\n',
    known: id => planner.known(String(id)),
    standalone(id, followUp, reference) {
      const source = planner.standalone(String(id), followUp, reference)
      return source && { ...source, verify: () => modelLimits(root, id) }
    },
    original(id) {
      const source = planner.original(String(id))
      return source && { ...source, verify: () => modelLimits(root, id) }
    },
  })
  if (result.kind === 'refused') return refuse(result.reason)
  console.log(result.text)
}
