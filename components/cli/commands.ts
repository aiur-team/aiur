type Validation = { id: string, major: number, cliPath?: readonly string[] } |
  'duplicate' | 'unsupportedMajor' | { invalid: string }
type Lookup = {
  selected: readonly unknown[]
  validateOperation: (declaration: unknown) => Validation
  words?: readonly string[]
  help?: boolean
}
type Command = {
  owner: string
  operation: string
  major: number
  effect: string
  inputSchema: object
  resultSchema: object
  errorCodes: readonly string[]
  cli: {
    path: readonly string[]
    shortcut?: string
    options: Readonly<Record<string, unknown>>
    sources?: readonly string[]
    help: string
    example: string
    entryRef: string
  }
}
type Listing = {
  operation: string, major: number, owner: string, effect: string, purpose: string
  path: readonly string[] | null, shortcut: string | null, flags: string[]
  sources: readonly string[], example: string | null
}
type Resolution =
  | { kind: 'command', command: Command }
  | { kind: 'choose', choices: string[] }
  | { kind: 'help', commands: Listing[], text: string }
  | { kind: 'unknown' | 'duplicate' }

type Claim = { operation: string, command?: Command }
type Index = Map<string, Claim | null>

function claim(index: Index, key: string, value: Claim) {
  // null marks a collision. A later contribution can never replace it.
  index.set(key, index.has(key) ? null : value)
}

const reserved = /^(--)?(help|json)$/
const word = /^[a-z][a-z0-9-]*$/

function table({ selected, validateOperation }: Lookup) {
  const names: Index = new Map(), paths: Index = new Map()
  for (const data of selected) {
    // Check entries independently so selection order cannot choose a winner.
    const result = validateOperation(data)
    const command = data as Command
    if (result === 'unsupportedMajor') {
      // BO-04 stops before checking CLI metadata for other versions. A conflicting
      // name or path is still unsafe, but a private or reserved entry claims nothing.
      const cli = command.cli
      if (!Array.isArray(cli?.path) || !cli.path.length || !cli.options ||
          typeof cli.options !== 'object' || Array.isArray(cli.options) ||
          cli.path.some(x => typeof x !== 'string' || !word.test(x)) ||
          Object.keys(cli.options).some(key => reserved.test(key))) continue
    } else if (typeof result === 'string' || !('cliPath' in result) || !result.cliPath) continue

    const { operation, cli } = command
    const value = result === 'unsupportedMajor' ? { operation } : { operation, command }
    claim(names, operation, value)
    if (cli.path.length > 1) claim(paths, JSON.stringify(cli.path), value)
  }

  const shortcuts = new Map<string, Command[]>()
  for (const value of names.values()) {
    if (!value?.command) continue
    const { path, shortcut } = value.command.cli
    for (const key of new Set([path.length === 1 ? path[0] : undefined, shortcut])) {
      if (typeof key !== 'string' || !word.test(key) || reserved.test(key)) continue
      const owners = shortcuts.get(key) ?? []
      owners.push(value.command)
      shortcuts.set(key, owners)
    }
  }
  return { names, paths, shortcuts }
}

function help({ names, paths, shortcuts }: ReturnType<typeof table>, words: readonly string[]): Resolution {
  const commands: Listing[] = []
  const lines = ['aiur <command> [--help] [--json]']
  for (const operation of [...names.keys()].sort()) {
    const command = names.get(operation)?.command
    if (!command) continue
    const { owner, major, effect, cli } = command
    const usablePath = cli.path.length === 1 ? shortcuts.get(cli.path[0])?.length === 1 :
      paths.get(JSON.stringify(cli.path)) !== null
    const shortcut = cli.shortcut && shortcuts.get(cli.shortcut)?.length === 1 ? cli.shortcut : null
    const path = usablePath ? cli.path : null
    const exact = words.length === 1 && (words[0] === operation || shortcuts.get(words[0])?.includes(command))
    if (!exact && !words.every((part, i) => path?.[i] === part)) continue
    const flags = Object.keys(cli.options).map(key => key.startsWith('--') ? key : '--' + key).sort()
    const sources = cli.sources ?? []
    commands.push({ operation, owner, major, effect, purpose: cli.help, flags, sources,
      path, shortcut, example: path ? cli.example : null })
    lines.push(['aiur', path?.join(' ') ?? operation, ...flags].join(' '),
      '  ' + cli.help + ' (' + [owner, operation + '@' + major, effect].join(', ') + ')')
    if (shortcut) lines.push('  Shortcut ' + shortcut)
    if (sources.length) lines.push('  Input from ' + sources.join(' or '))
    if (path) lines.push('  ' + cli.example)
  }
  if (words.length && !commands.length) return { kind: 'unknown' }
  // Package text cannot insert terminal controls or impersonate a separate help line.
  const plain = lines.map(line => line.replace(/[\p{Cc}\p{Bidi_Control}\p{Zl}\p{Zp}]/gu, ' '))
  return { kind: 'help', commands, text: plain.join('\n') }
}

/**
 * Resolve command words in a trusted installer's selected BO-04 declarations without loading an owner.
 * @param input - Supply the shared validateOperation function and individual command words without flags.
 * Set help to list all commands, one namespace or one operation. Keep entryRef opaque until dispatch.
 * @returns Help, a single binding, sorted alternatives or a refusal. Discovery grants no permission to run it.
 */
export function resolveCommand(input: Lookup): Resolution {
  const index = table(input)
  const words = input.words ?? []
  if (input.help) return help(index, words)
  if (words.length === 1 && !words[0].includes('.')) {
    const matches = index.shortcuts.get(words[0]) ?? []
    if (matches.length > 1) return { kind: 'choose', choices: matches.map(c => c.operation).sort() }
    return matches.length ? { kind: 'command', command: matches[0] } : { kind: 'unknown' }
  }
  const found = words.length === 1 ? index.names.get(words[0]) : index.paths.get(JSON.stringify(words))
  if (found === null || (found && index.names.get(found.operation) === null)) return { kind: 'duplicate' }
  return found?.command ? { kind: 'command', command: found.command } : { kind: 'unknown' }
}
