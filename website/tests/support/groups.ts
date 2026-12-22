import { readFileSync } from 'node:fs'
import { strokes } from '../../src/home/glyphs.js'

// Compare the rendered site to the approved catalog, independent of the UI projection.
type Tool = typeof import('../../public/directory.json')['components'][number]
export const groups: {
  name: string, members: string[], summary: string, features?: string[], diagram?: Tool['diagram']
  capability?: { id: string }
}[] =
  JSON.parse(readFileSync('../docs/research/2026-12-15-aiur-v1-component-review/implementation/integration/groups.json', 'utf8'))

const owner = new Map(groups.flatMap(group =>
  (group.capability ? [group.capability.id] : group.members).map(id => [id, group] as const)))
export function readMore(id: string) {
  if (id === 'donate') return '/docs/donate'
  const group = owner.get(id)!
  return group.capability?.id === id || (group.members.length > 1 && group.members[0] === id)
    ? '/docs/?group=' + group.name.toLowerCase() + '#component-detail'
    : '/docs/components/' + id
}

// A station can use a tool ID. Its group supplies the name and its lead supplies the icon.
const { components }: typeof import('../../public/directory.json') =
  JSON.parse(readFileSync('public/directory.json', 'utf8'))
const icons: Record<string, string> = strokes
export const tools = Object.fromEntries(components.map(({ id, name, icon }) =>
  [id, { name, path: icons[icon], lead: owner.get(id)!.members[0], group: owner.get(id)!.name }]))
