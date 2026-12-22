// Authoring only. Nothing in a package, session or default prompt imports the source audit.
import assert from 'node:assert/strict'
import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { anchor, skillTree, type Leaf } from './skill-tree.mts'

// Build tools can pass the snapshot location even when this module is bundled.
function files(here: string) {
  const read = (file: string) => readFileSync(join(here, file), 'utf8')
  return {here, read, json: (file: string) => JSON.parse(read(file))}
}

// Only a proposed host spelling. Never use this to select an installed skill.
export function pluginName(name: string) {
  const [token, ...args] = name.split(' ')
  const exceptions: Record<string, string> = {
    '/aiur': 'discover', '/aiur-agent-run': 'agent', '/aiur-artifact-bridge': 'artifacts'
  }
  const base = exceptions[token] ?? token.replace(/^\/(?:aiur-)?/, '')
  return ['aiur:' + base, ...args].join(' ')
}

const annex = '../additions/login-profiles/'
type Source = [file: string, use: string]
type Prior = { v0?: Source, external?: Source, anthropic?: Source, missing?: string }
export type Citation = { kind: 'V0' | 'E' | 'M' | 'OGM' | 'A', name: string, url: string, use?: string }
export type Skill = Leaf & {
  number: string
  area: string
  family: string
  status: 'Outline' | 'Procedure' | 'Guide' | 'File'
  gap: string
  citations: Citation[]
}

function accountRoutes({here, read}: ReturnType<typeof files>): Leaf[] {
  const root = annex + 'skills/'
  const paths = readdirSync(join(here, root), {withFileTypes: true})
    .filter(p => p.isDirectory()).map(p => p.name).sort()
  return paths.map(key => {
    const guide = root + key + '/SKILL.md'
    const text = read(guide)
    const task = text.match(/^description: (.+)$/m)?.[1]
    assert(task && text.includes('name: ' + key + '\n') && text.includes('disable-model-invocation: true'))
    const when = [...text.matchAll(/\[`(\/[-a-z]+)`\]\(\.\.\/([-a-z]+)\/SKILL.md\)/g)].map((m): [string, string] => {
      assert.equal(m[1], '/' + m[2])
      assert(paths.includes(m[2]))
      const line = text.slice(0, m.index).split('\n').at(-1)!
      const cue = line.startsWith('| ') ? line.split('|')[1].trim() : line.split('. ').at(-1)!.trim().replace(/,? use$/, '')
      assert(cue)
      return [cue, m[1]]
    })
    return {id: '/' + key, name: '/' + key, owner: key.startsWith('artifact-') ? 'BO-63' : 'BO-24', task, guide, when}
  })
}

function sourcesFor(leaves: Leaf[], {read, json}: ReturnType<typeof files>) {
  const data: {archive: string, everdred: string, anthropics: string, guides: Record<string, Prior>} = json('skill-sources.json')
  const refs = new Map<string, Citation[]>(leaves.map(l => [l.id, []]))
  const add = (id: string, source: Citation) => {
    const list = refs.get(id)
    assert(list, 'Unknown source owner ' + id)
    assert.match(source.url, /^https:\/\/github\.com\/[\w-]+\/[\w-]+\/blob\/[a-f\d]{40}\//)
    assert(!list.some(r => r.url === source.url), id + ' duplicate citation')
    list.push(source)
  }
  const external = 'https://github.com/its-everdred/skills/blob/' + data.everdred + '/'
  for (const [id, origin] of Object.entries(data.guides)) {
    assert(refs.has(id))
    if (origin.v0) {
      const [file, use] = origin.v0
      assert.match(file, /^[-.a-zA-Z0-9_/]+\.md#L\d+-L\d+$/)
      add(id, {kind: 'V0', name: file.split('/')[0], use,
        url: 'https://github.com/aiur-team/aiur/blob/' + data.archive + '/.claude/skills/' + file})
    }
    if (origin.anthropic) {
      const [file, use] = origin.anthropic
      add(id, {kind: 'A', name: file.split('/')[0], use,
        url: 'https://github.com/anthropics/skills/blob/' + data.anthropics + '/skills/' + file})
    }
    if (origin.external) {
      const [file, use] = origin.external
      add(id, {kind: 'E', name: file.split('/')[0], use, url: external + file})
    }
  }
  const study = json('../../library/src/policies.json').skillLibrary.study
  for (const action of study.actions) {
    for (const key of action.sources) {
      const [name, url] = study.sources[key]
      const kind = url.includes('/aiur-team/') ? 'V0' : url.includes('/open-game-maker/') ? 'OGM' : 'E'
      add(action.action, {kind, name, url})
    }
  }
  const aliases = [...read(annex + 'SKILLS.md').matchAll(/\[`(\/[-a-z]+)`\].+?\[Upstream\]\(([^)]+)\)/g)]
  assert.equal(aliases.length, 5)
  for (const [,id,url] of aliases) add(id, {kind:'E', name:id.slice(1), url})

  // The comparison table owns the selection and exact pin. No second crosswalk.
  const sourceRows = read('POCOCK.md').split('\n').filter(l => l.startsWith('| ['))
  assert.equal(sourceRows.length, 39)
  for (const row of sourceRows) {
    const [,,owner,decision] = row.split(' | ')
    const [,name,url] = row.match(/^\| \[([\w-]+)\]\(([^)]+)\) /) ?? []
    if (owner === 'Skip') continue
    const match = owner.match(/^\[`([^`]+)`\]\(SKILLS\.md#([^)]+)\)$/)
    const leaf = leaves.find(l => l.name === match?.[1])
    assert(name && leaf && anchor(leaf.name) === match?.[2] && decision, owner)
    add(leaf.id, {kind:'M', name, url})
  }
  return { refs, guides: data.guides }
}

// This index also runs in the website build on Node 20.
function groupSkills(rows: Skill[], field: 'family' | 'area') {
  const groups = new Map<string, Skill[]>()
  for (const skill of rows) {
    const key = skill[field]
    const members = groups.get(key)
    if (members) members.push(skill)
    else groups.set(key, [skill])
  }
  return groups
}

export function skillIndex(here = import.meta.dirname) {
  const snapshot = files(here)
  const { json } = snapshot
  const { leaves, rules } = skillTree(join(here, '../..'))
  const accounts = accountRoutes(snapshot)
  const all = [...leaves, ...accounts]
  const { refs, guides } = sourcesFor(all, snapshot)
  const procedures = new Set(json('../../library/src/policies.json').skillLibrary.study.actions.map((a: {action:string}) => a.action))
  const categories = new Map<string, string>()
  for (const group of json('groups.json')) {
    for (const id of group.members) categories.set(id, group.category)
    if (group.capability) categories.set(group.capability.id, group.category)
  }
  const byOwner = new Map<string, string>(json('../../plan.json').tickets.map((t: {id:string, component:string}) => [t.id, categories.get(t.component)!]))
  const rows: Skill[] = all.map(l => {
    const file = l.id.startsWith('/')
    const status = file ? 'File' : l.id.startsWith('BO-') ? 'Outline' : procedures.has(l.id) ? 'Procedure' : 'Guide'
    const gap = status === 'Outline' ? guides[l.id]?.missing : file ? 'User-selected draft. Check the client before installation.'
      : status === 'Procedure' ? 'Review the example against the current caller.' : 'Check availability and authority in the intended client.'
    assert(gap && l.task, 'Missing outline or scope ' + l.name)
    // Updates has its own heading under Integrate, but uses the directory plugin command.
    const family = file ? '/aiur-login' : l.id === 'updates' ? l.name : l.name.split(' ')[0]
    return { ...l, number:'', family, area: file ? 'usage' : byOwner.get(l.owner) ?? categories.get(l.owner) ?? 'usage',
      status, gap, citations: refs.get(l.id)! }
  })
  const byId = new Map(rows.map(r => [r.id, r]))
  assert.equal(byId.size, rows.length)
  assert.equal(new Set(rows.map(r => r.name)).size, rows.length)
  const families = groupSkills(rows, 'family')
  for (const [name, members] of families) {
    // A family spans several tools. Place it once with its most frequent area.
    const area = [...groupSkills(members, 'area')].sort((a,b) => b[1].length - a[1].length)[0][0]
    for (const row of members) {
      row.area = name === '/aiur' ? 'root' : area
      for (const [cue,target] of row.when ?? []) assert(cue && byId.has(target), row.id + ' → ' + target)
    }
  }
  const order = ['root','plan','run','ship','usage','connect','extend']
  const sorted = rows.sort((a,b) => order.indexOf(a.area)-order.indexOf(b.area) || a.family.localeCompare(b.family,'en') ||
    Number(b.name===b.family)-Number(a.name===a.family) || a.name.localeCompare(b.name,'en'))
  sorted.forEach((s,i) => {s.number = String(i+1).padStart(2,'0')})
  return { rows: sorted, byId, rules }
}
