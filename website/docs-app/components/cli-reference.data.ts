import { strict as assert } from 'node:assert'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { defineLoader } from 'vitepress'
import { commandManifest, type Command } from '../../../docs/research/2026-12-15-aiur-v1-component-review/implementation/integration/cli-manifest.mts'
import { assemble, research } from '../scripts/audit'
import { commandAnchor } from '../scripts/command-anchor'

type PublicCommand = Pick<Command, 'command' | 'purpose' | 'effect' | 'proposed' | 'viewProposal'> & {
  anchor: string
  owner: { name: string, slug: string }
}
declare const data: PublicCommand[]
export { data }

const base = research + '/implementation/integration/'
export default defineLoader({
  watch: [base + 'interfaces.json', base + 'groups.json', base + 'cli-manifest.mts', research + '/plan.json']
    .map(path => '../../../' + path),
  load() {
    const root = resolve('../..')
    const read = (name: string) => JSON.parse(readFileSync(resolve(root, base + name + '.json'), 'utf8'))
    const commands = commandManifest(read('interfaces'), read('groups'), true)
    const { directory: { rows, groups } } = assemble(root)
    const tools = new Map(rows.map(row => [row.id, row.slug]))
    // Only public product names and slugs cross into the guide. Each tool
    // keeps its own declarations, even when several share one namespace.
    const indexed: PublicCommand[] = commands.map(({ owner, command, purpose, effect, proposed, viewProposal }) => {
      const tool = tools.get(owner)
      const group = groups.find(g => tool ? g.members.includes(tool) : g.capability?.id === owner)
      assert(group, 'Missing public owner for ' + command)
      return {
        command, purpose, effect, anchor: commandAnchor(command),
        owner: { name: group.name, slug: group.slug },
        ...(proposed && { proposed }), ...(viewProposal && { viewProposal })
      }
    })
    assert.equal(new Set(indexed.map(row => row.anchor)).size, indexed.length, 'Duplicate CLI bookmark')
    return indexed
  }
})
