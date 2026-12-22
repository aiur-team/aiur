import { readFileSync, readdirSync } from 'node:fs'
import { resolve } from 'node:path'
import { defineLoader } from 'vitepress'
import { catalog } from '../scripts/usage'
import { groups, stories, readExamples } from '../scripts/journeys'
import { readArchitectures, type Architecture } from '../scripts/architectures'

declare const data: Record<string, Architecture>
export { data }

export default defineLoader({
  watch: ['../../diagrams/guides/*.architecture.json', '../../../'+stories, '../../../'+groups],
  load() {
    const root = resolve('../..')
    const folder = resolve(root,'website/diagrams/guides')
    const documents = readdirSync(folder).filter(f => f.endsWith('.architecture.json'))
      .map(name => JSON.parse(readFileSync(resolve(folder,name),'utf8')))
    const { directory } = catalog(root)
    const [full] = readExamples(root)
    return readArchitectures(documents, directory.groups, full.steps)
  }
})
