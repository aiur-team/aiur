import { resolve } from 'node:path'
import { defineLoader } from 'vitepress'
import { groups, stories, readExamples, type Example } from '../scripts/journeys'
import { catalog } from '../scripts/usage'

export type { Stage } from '../scripts/journeys'
declare const data: { routes: Example[], tools: Record<string, {name:string, family:string, icon:string}> }
export { data }

export default defineLoader({
  watch: [stories,groups].map(p => '../../../'+p).concat('../../public/directory.json'),
  load() {
    const root=resolve('../..')
    const routes = readExamples(root)
    const {directory}=catalog(root)
    const tools = Object.fromEntries(directory.groups.map(({slug,name,family,icon}) => [slug,{name,family,icon}]))
    for (const {steps} of routes) for (const step of steps) {
      for (const [slug] of step.tools) if (!Object.hasOwn(tools,slug)) throw Error('Unknown component '+slug)
    }
    return {routes, tools}
  }
})
