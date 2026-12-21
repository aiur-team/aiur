import { withBase } from 'vitepress'
import { data } from './directory.data'
import { route } from '../../src/home/stations.js'

export type Group = typeof data.groups[number]
export const groupFor = new Map(data.groups.flatMap(g => g.members.map(slug => [slug, g] as const)))
export const families = route.map(({ owner, action }) => {
  const station = data.rows.find(r => r.slug === owner)!
  const category = data.families.find(f => f.id === station.family)!
  return { ...category, station, action,
    groups: data.groups.filter(g => g.family === category.id).sort((a,b) => a.name.localeCompare(b.name, 'en')) }
})

export function guideLink(slug: string, agent: boolean, kind: 'component' | 'group' = 'component') {
  return withBase('/?' + kind + '=' + encodeURIComponent(slug) + (agent ? '&view=agent' : '') + '#component-detail')
}
