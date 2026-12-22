import { withBase } from 'vitepress'
import { commandAnchor } from '../scripts/command-anchor'
import { data } from './directory.data'
import { route } from '../../src/home/stations.js'
import { balanceFor } from '../../src/home/balance.js'

export type Group = typeof data.groups[number]
export function groupRating(group: Group, tools: readonly {name: string, level: number}[]) {
  return balanceFor(group.capability ? [{ name: group.name, level: group.capability.level }] : tools)
}
export function findGroup(query: string) {
  const term = query.trim().toLowerCase().replace(/\s+/g, ' ')
  return data.groups.find(g => g.slug === term || (g.capability &&
    (g.capability.aliases.includes(term) || (term.length >= 3 && g.slug.startsWith(term)))))
}
export const groupFor = new Map(data.groups.flatMap(g => g.members.map(slug => [slug, g] as const)))
export const families = route.map(({ owner, action }) => {
  const station = data.rows.find(r => r.slug === owner)!
  const category = data.families.find(f => f.id === station.family)!
  return { ...category, station, action,
    groups: data.groups.filter(g => g.family === category.id).sort((a,b) => a.name.localeCompare(b.name, 'en')) }
})

export function isDonatePath(path: string) {
  return path.replace(/(?:\.html|\/|\/index\.html)$/, '') === withBase('/donate')
}

// Preserve a shared Agent link even when this tab has no stored preference.
export function referenceLink(path: string, anchor: string, agent: boolean) {
  return withBase(path + (agent ? '?view=agent' : '') + '#' + anchor)
}

export function commandLink(command: string, agent: boolean) {
  return referenceLink('/components/cli', commandAnchor(command), agent)
}

export function guideLink(slug: string, agent: boolean, kind: 'component' | 'group' = 'component') {
  if (kind === 'group' && slug === 'donate') return withBase('/donate' + (agent ? '?view=agent' : ''))
  return withBase('/?' + kind + '=' + encodeURIComponent(slug) + (agent ? '&view=agent' : '') + '#component-detail')
}
