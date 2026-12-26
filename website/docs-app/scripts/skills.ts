import { strict as assert } from 'node:assert'
import { resolve } from 'node:path'
import { research } from './audit.ts'
import { donateInstructions } from './groups.ts'
import { isDeferred } from '../../../docs/research/2026-12-15-aiur-v1-component-review/implementation/tools/presentation.mjs'
import { pluginName, skillIndex } from '../../../docs/research/2026-12-15-aiur-v1-component-review/implementation/integration/skill-index.mts'
import { anchor, study } from '../../../docs/research/2026-12-15-aiur-v1-component-review/implementation/integration/skill-tree.mts'

const base = 'https://github.com/aiur-team/aiur/blob/v1/' + research + '/'
const verifyInstructions = 'https://github.com/aiur-team/aiur/blob/v1/components/verify/SKILL.md'
const updatesBrief = 'https://github.com/aiur-team/aiur/blob/v1/docs/spec/updates.md#agent-brief'
const integration = 'implementation/integration/'
function github(path: string) {
  const url = new URL(path, base + integration)
  assert(url.href.startsWith(base) || url.href === updatesBrief, 'Invalid skill guide ' + path)
  return url.href
}

// Search and the static directory share one build-time projection.
export function publicSkills(root: string) {
  const { rows, rules } = skillIndex(resolve(root, research, integration))
  const active = rows.filter(row => !isDeferred(row.owner))
  const byId = new Map(active.map(row => [row.id, row]))
  const entries = active.map(({ id, name, family, area, task, status, when, rule, guide, citations }) => {
    assert(task && (!rule || rules[rule]), name)
    const [command, action] = pluginName(name).split(' ')
    return {
      name, family, area, task, status, id: anchor(name), command, action,
      source: id === 'donate' ? donateInstructions : id === 'formal' ? verifyInstructions : github(guide),
      rule: rule ? { name: rule, text: rules[rule].text, href: github(study + '#rule-' + rule) } : undefined,
      next: (when ?? []).map(([cue, id]) => {
        const target = byId.get(id)
        assert(target, 'Unpublished route from ' + name)
        return { cue, name: target.name, id: anchor(target.name) }
      }),
      sources: citations.map(({name, url, use}) => ({name, url, use, repo: new URL(url).pathname.split('/')[1]}))
    }
  })
  assert.equal(new Set(entries.map(s => s.id)).size, entries.length, 'Duplicate skill bookmark')
  assert.deepEqual(entries.filter(s => s.area === 'root').map(s => s.name), ['/aiur', '/aiur donate'])
  return { entries, names: github('SKILLS.md#plugin-names') }
}

export type SkillDirectory = ReturnType<typeof publicSkills>
