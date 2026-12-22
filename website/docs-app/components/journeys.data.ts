import { resolve } from 'node:path'
import { defineLoader } from 'vitepress'
import { groups, stories, readExamples, type Example } from '../scripts/journeys'
import { catalog } from '../scripts/usage'
import { readActivities, type Activity, type Recovery } from '../scripts/activities'
import { research } from '../scripts/audit'

export type { Stage } from '../scripts/journeys'
export type Tool = {name:string, family:string, icon:string}
export type ActivityContext = {
  components: Record<string,Tool>, owners: Record<string,string>,
  guide: (slug:string)=>string, agent: boolean
}
declare const data: {
  routes: Example[], tools: Record<string,Tool>, owners: Record<string,string>,
  activities: Record<string,Activity[]>, recoveries: Record<string,Recovery[]>
}
export { data }

export default defineLoader({
  watch: [stories,groups,...['graph.json','sources/*.json','guides/*.json','integration/*.json']
    .map(file=>research+'/implementation/'+file)].map(p => '../../../'+p)
    .concat('../../public/directory.json','./activities.json','./recoveries.json','./signatures/*.json'),
  load() {
    const root=resolve('../..')
    const routes = readExamples(root)
    const source=catalog(root)
    const {directory}=source
    const tools = Object.fromEntries(directory.groups.map(({slug,name,family,icon}) => [slug,{name,family,icon}]))
    for (const {steps} of routes) for (const step of steps) {
      for (const [slug] of step.tools) if (!Object.hasOwn(tools,slug)) throw Error('Unknown component '+slug)
    }
    const owners = Object.fromEntries(directory.rows.map(({id,name})=>[id,name]))
    return {tools,owners,...readActivities(root,routes,source)}
  }
})
