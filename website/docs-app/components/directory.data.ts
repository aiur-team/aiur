import { defineLoader } from 'vitepress'
import { resolve } from 'node:path'
import { assemble, research, type Audit } from '../scripts/audit'

declare const data: Audit['directory']
export { data }

export default defineLoader({
  watch: ['audit/*.json', 'library/src/*.json', 'plan.json', 'inventory.json',
    'implementation/sources/*.json', 'implementation/launch/order.json', 'implementation/graph.json',
    'implementation/tools/presentation.mjs', 'implementation/integration/skill-links.json'].map(p => '../../../' + research + '/' + p),
  load: () => assemble(resolve('../..')).directory
})
