import { defineLoader } from 'vitepress'
import { comparePort, readPortInputs } from '../scripts/port-checks.mjs'

declare const data: ReturnType<typeof comparePort>
export { data }

const audit = 'docs/research/2026-12-27-v0-outcomes/'
const history = 'docs/research/2026-12-15-aiur-v1-component-review/implementation/integration/history/'
const progress = 'website/public/build/snapshot.json'
const revision = 'website/v1-source.json'

export default defineLoader({
  watch: [audit+'cases/*.md', audit+'follow-up.md', history+'*.json', progress, revision].map(path => '../../../'+path),
  load() { return comparePort(readPortInputs()) },
})
