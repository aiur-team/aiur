import { defineLoader } from 'vitepress'
import { resolve } from 'node:path'
import { readFileSync } from 'node:fs'
import { research, type Audit } from '../scripts/audit'
import { userGuides, type PublicGuide } from '../scripts/usage'
import { publicSkills } from '../scripts/skills'
import { walkthroughs } from '../scripts/walkthroughs'

type Scope = {factory:string, product:string|null, guard:string, boundary:'code'|'skill'|'both'}
// Show one setting that explains a decision in the diagram. Values always
// come from the tool's full YAML example, never from a separate default.
const highlights: Record<string, string> = {
  runner: 'progress_interval_seconds', review_policy: 'require_different_model', session_launcher: 'layout',
  tickets: 'ready_label', workflow: 'review_gates', workspace: 'retention.mode', project_runtime: 'isolation',
  quota: 'refresh_minutes', stream_deck: 'key_bindings.key_2.operation', release_manager: 'rollback',
  conversation_widget: 'layout', mcp_server: 'call_scope', skills: 'install_scope'
}
function setting(config: PublicGuide['config']) {
  if (!config) return
  const key = highlights[config.section] ?? config.entries[0][0]
  const picked = config.entries.find(([k]) => k === key)
  if (!picked) throw new Error('Unknown example setting ' + config.section + '.' + key)
  const value = picked[1]
  return { section: config.section, key, value: Array.isArray(value) ? '[' + value.join(', ') + ']' : String(value) }
}

// Keep full examples, settings and types in each tool's lazy-loaded module.
function previewOf(guide: PublicGuide) {
  return {
    commands: guide.commands, channels: guide.channels,
    setting: setting(guide.config),
    calls: guide.calls.map(({ name, anchor, summary }) => ({ name, anchor, summary })),
    callable: guide.referenceKind === 'call'
  }
}
declare const data: Audit['directory'] & {
  walkthroughs: ReturnType<typeof walkthroughs>, scopes: Record<string,Scope>,
  skillIds: Record<string,string>, previews: Record<string,ReturnType<typeof previewOf>>,
  relationships: [string,string,string][]
}
export { data }

export default defineLoader({
  watch: ['audit/*.json', 'library/src/*.json', 'plan.json', 'inventory.json',
    'implementation/sources/*.json', 'implementation/guides/*.json', 'implementation/integration/interfaces.json',
    'implementation/additions/*/component.json',
    'implementation/launch/order.json', 'implementation/graph.json',
    'implementation/tools/presentation.mjs', 'implementation/integration/skill-links.json',
    'implementation/integration/groups.json', 'implementation/integration/scopes.json', 'implementation/integration/methods.json']
    .map(p => '../../../' + research + '/' + p).concat('../../public/directory.json', '../../diagrams/walkthroughs/*.json'),
  load() {
    const root = resolve('../..')
    const { directory, components, productLinks: relationships } = userGuides(root)
    const skillIds = Object.fromEntries(publicSkills(root).entries.map(s => [s.name, s.id]))
    const bundled = new Set(directory.groups.flatMap(g => g.members.length > 1 ? g.members : []))
    const previews = Object.fromEntries(components.filter(g => bundled.has(g.slug)).map(g => [g.slug,previewOf(g)]))
    const scopes:Record<string,Scope> = JSON.parse(readFileSync(resolve(root,research,'implementation/integration/scopes.json'),'utf8'))
    for (const group of directory.groups) {
      if (!scopes[group.slug]?.factory || !scopes[group.slug]?.guard) throw Error('Missing use cases for '+group.name)
    }
    return { ...directory, previews, skillIds, relationships, walkthroughs: walkthroughs(root, directory), scopes }
  }
})
