import { defineLoader } from 'vitepress'
import { resolve } from 'node:path'
import { research, type Audit } from '../scripts/audit'
import { catalog } from '../scripts/usage'
import { walkthroughs } from '../scripts/walkthroughs'

declare const data: Audit['directory'] & { walkthroughs: ReturnType<typeof walkthroughs> }
export { data }

export default defineLoader({
  watch: ['audit/*.json', 'library/src/*.json', 'plan.json', 'inventory.json',
    'implementation/sources/*.json', 'implementation/additions/*/component.json',
    'implementation/launch/order.json', 'implementation/graph.json',
    'implementation/tools/presentation.mjs', 'implementation/integration/skill-links.json',
    'implementation/integration/groups.json', 'implementation/integration/methods.json']
    .map(p => '../../../' + research + '/' + p).concat('../../public/directory.json', '../../diagrams/walkthroughs/*.json'),
  load() {
    const root = resolve('../..')
    const { directory } = catalog(root)
    return { ...directory, walkthroughs: walkthroughs(root, directory) }
  }
})
