// The study and directory share the resolved actions, including supplemental procedures.
import assert from 'node:assert/strict'
import {readFileSync, writeFileSync} from 'node:fs'
import {join} from 'node:path'
import {anchor, skillTree, study} from './skill-tree.mts'

const root = join(import.meta.dirname, '../..')
const read = (name: string) => JSON.parse(readFileSync(join(root, name), 'utf8'))
type Procedure = {
  action: string, owner: string, rule: string, title: string, sources: string[],
  method: string, example: string, pass: string, boundary: string
}

export function syncSkillStudy(write = false, {leaves, rules} = skillTree(root)) {
  const homes: {component: string, id: string, study: string}[] = read('inventory.json')
  const ownerLink = (owner: string) => {
    const home = homes.find(h => h.component === owner)
    assert(home, 'Unknown study owner ' + owner)
    return '[' + home.id + '](' + home.study.replace(/^studies\//, '') + ')'
  }
  const {actions, sources}: {actions: Procedure[], sources: Record<string, [string, string]>} =
    read('library/src/policies.json').skillLibrary.study
  const sections: string[] = []
  for (const a of actions) {
    const route = leaves.find(l => l.id === a.action)
    assert(route, 'Missing procedure ' + a.action)
    assert([a.method, a.example, a.pass, a.boundary].every(text => text?.trim()), 'Incomplete procedure ' + a.action)
    const links = a.sources.map(key => {
      const [label, url] = sources[key]
      return '[' + label + '](' + url + ')'
    })
    sections.push('### ' + a.title,
      '`' + route.name + '` · ' + ownerLink(a.owner) + ' · [Rule ' + a.rule + '](#rule-' + a.rule + ')',
      a.method, '**Example.** ' + a.example, '**Pass.** ' + a.pass, '**Boundary.** ' + a.boundary,
      links.join(' · '))
  }
  sections.push('## Shared references and their owners',
    'Read only the rules named by the chosen action and the current step. The owner maintains one source. A standalone guide can ship the selected text without installing its author’s component. Each consumer link opens the action that uses the rule.')
  for (const [id, rule] of Object.entries(rules)) {
    const consumers = leaves.filter(l => l.rule === id).map(l => {
      const href = l.guide.startsWith(study + '#') ? l.guide.slice(study.length)
        : '../implementation/integration/SKILLS.md#' + anchor(l.name)
      return '[`' + l.name + '`](' + href + ')'
    })
    assert(consumers.length, 'Unused skill rule ' + id)
    sections.push('### Rule ' + id, rule.text,
      '**Owner** ' + ownerLink(rule.owner) + ' · **Used by** ' + consumers.sort().join(' · '))
  }

  // Keep the historical pilot, narrative and installation checks outside this block.
  const file = join(import.meta.dirname, study)
  const source = readFileSync(file, 'utf8')
  const [before, body, after, extra] = source.split(/<!-- skill-study:(?:start|end) -->/)
  const start = '<!-- skill-study:start -->', end = '<!-- skill-study:end -->'
  assert(extra === undefined && source === before + start + body + end + after,
    'Expected one marked skill study block')
  const expected = '\n\n' + sections.join('\n\n') + '\n\n'
  const check = (content: string) => assert(content === expected,
    'Stale studies/skills.md. Run node implementation/integration/skills.mts --write from the review directory')
  // Both controls keep the correct heading and substitute plausible content from a different section.
  assert.throws(() => check(expected.replace(rules.revision.text, rules.intent.text)), /Stale studies/)
  assert.throws(() => check(expected.replace('**Example.** ' + actions[0].example,
    '**Example.** ' + actions[1].example)), /Stale studies/)
  if (write && body !== expected) writeFileSync(file, before + start + expected + end + after)
  else check(body)
}
