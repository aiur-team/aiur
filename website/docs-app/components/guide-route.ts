import { withBase } from 'vitepress'
import { data } from './directory.data'
import { route } from '../../src/home/stations.js'

export const groups = route.map(({ owner, action }) => {
  const station = data.rows.find(r => r.slug === owner)!
  const category = data.families.find(f => f.id === station.family)!
  return { ...category, station, action,
    rows: data.rows.filter(r => r.family === category.id)
      .sort((a,b) => a.name.localeCompare(b.name, 'en')) }
})

export function guideLink(slug: string, agent: boolean) {
  return withBase('/?component=' + encodeURIComponent(slug) + (agent ? '&view=agent' : '') + '#component-detail')
}
