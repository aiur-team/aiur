import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { defineLoader } from 'vitepress'
import { comparePort } from '../scripts/port-checks.mjs'

declare const data: ReturnType<typeof comparePort>
export { data }

const audit = 'docs/research/2026-12-27-v0-outcomes/'
const history = 'docs/research/2026-12-15-aiur-v1-component-review/implementation/integration/history/'
const progress = 'website/public/build/snapshot.json'
const revision = 'website/v1-source.json'

export default defineLoader({
  watch: [audit+'cases/*.md', audit+'follow-up.md', history+'*.json', progress, revision].map(path => '../../../'+path),
  load() {
    const read = (path: string) => readFileSync(resolve('../..', path), 'utf8')
    const reports = ['lifecycle', 'operations', 'landing', 'integration'].map(name => read(audit+'cases/'+name+'.md'))
    const owners = ['lifecycle', 'stability', 'budget', 'operator', 'landing', 'ogm', 'integration', 'structure']
      .flatMap(name => JSON.parse(read(history+name+'.json')))
    return comparePort({
      reports, owners, followup: read(audit+'follow-up.md'),
      tickets: JSON.parse(read(progress)).plan.tickets,
      revision: JSON.parse(read(revision)).revision,
    })
  },
})
