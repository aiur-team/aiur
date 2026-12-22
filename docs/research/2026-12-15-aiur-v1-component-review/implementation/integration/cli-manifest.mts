// Projection for design checks, help examples and docs. No installation, imports of
// component code, network discovery or execution. Only owners declare paths.
import { strict as assert } from 'node:assert'

type View = { flags: string[], help: string }
type Port = {
  entry: string, cli?: string, effect: string, packet?: string, help?: string, flags?: string[], viewProposal?: View
}
type Surface = Port & {
  owner: string, capability: string, kind: string, more?: Port[], cliProposals?: Port[]
}
type Listing = { capability?: { id: string, cli: string, command?: Port, plannedCli?: Port[] } }
const labels = { read: 'Read', preview: 'Preview', change: 'Change', execute: 'Run', watch: 'Watch' }
export type Command = {
  owner: string, entry: string, command: string, purpose: string, effect: string,
  proposed?: true, viewProposal?: View
}

export function commandManifest(surfaces: Surface[], groups: Listing[], proposals = false): Command[] {
  const result: Command[] = []
  const claimed = new Set<string>()
  const identities = new Set<string>()
  function add(owner: string, port: Port, proposed = false) {
    const { entry, effect, help, viewProposal } = port
    const root = port.cli
    assert(root && root === root.trim() && !/\s{2,}/.test(root), 'Missing or ambiguous command spelling for ' + entry)
    // Parse the public spelling, never import code or evaluate an argument.
    // Positional placeholders and flags are not part of the unique path.
    const words = root.split(' ')
    const operand = words.findIndex(w=>/^(--|<|[A-Z])/.test(w))
    const path = (operand < 0 ? words : words.slice(0,operand)).join(' ')
    const suffix = operand < 0 ? [] : words.slice(operand)
    for (const w of suffix) {
      assert(/^(?:<[a-z][a-z0-9_-]*>|[A-Z][A-Z0-9_]*|--[a-z][a-z0-9-]*)$/.test(w), 'Invalid operand ' + w)
    }
    const host = entry === 'aiur --help' && root === entry
    assert(host || /^aiur( [a-z][a-z0-9-]*)+$/.test(path), 'Invalid path ' + root)
    assert(!claimed.has(path), 'Duplicate CLI path ' + path)
    claimed.add(path)
    const identity = owner + '/' + entry
    assert(!identities.has(identity), 'Repeated binding for ' + identity)
    identities.add(identity)
    assert(help && help.trim() && Object.hasOwn(labels,effect), 'Command needs help and effect ' + identity)
    const flags = port.flags ?? []
    assert(!flags.length || !root.includes(' --'), 'Use one source for flags on ' + path)
    const inline = host ? [] : suffix.filter(w=>w.startsWith('--'))
    const allOptions = [...inline, ...flags, ...(viewProposal?.flags ?? [])]
    if (viewProposal) assert(viewProposal.help?.trim() && viewProposal.flags?.length, 'Incomplete proposal for ' + path)
    assert(new Set(allOptions).size === allOptions.length, 'Repeated option for ' + path)
    for (const option of allOptions) {
      assert(/^--[a-z][a-z0-9-]*$/.test(option) && option !== '--help', 'Bad option ' + option)
    }
    if (!host) assert(!root.includes('--help'), 'Help belongs to the CLI')
    if (proposed) {
      assert(port.packet?.startsWith('V1-' + owner.slice(3) + '-'), 'Mismatched owner for ' + entry)
      assert(!allOptions.includes('--json'), 'JSON output belongs to the CLI')
    }
    result.push({
      owner, entry, command:[root,...flags].join(' '), purpose:help, effect:labels[effect as keyof typeof labels],
      ...(proposed && { proposed:true as const }), ...(proposals && viewProposal && { viewProposal })
    })
  }
  for (const row of surfaces) {
    if (row.kind === 'host' && row.entry === 'aiur --help') add(row.owner, {...row, cli:row.entry})
    for (const port of [row, ...(row.more ?? [])]) if (port.cli) add(row.owner,port)
    if (proposals) for (const port of row.cliProposals ?? []) add(row.owner,port,true)
  }
  for (const {capability} of groups) {
    if (!capability) continue
    // A composite may link to another owner's command. Only its own exports
    // contribute new rows. A standalone script is not an Aiur subcommand.
    if (capability.command) add(capability.id, {...capability.command, cli:capability.cli})
    for (const port of capability.plannedCli ?? []) add(capability.id,port)
  }
  return result.sort((a,b) => a.command.localeCompare(b.command, 'en'))
}
