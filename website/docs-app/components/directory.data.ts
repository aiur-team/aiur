import { defineLoader } from 'vitepress'
import { resolve } from 'node:path'
import { readFileSync } from 'node:fs'
import { research, type Audit } from '../scripts/audit'
import { catalog } from '../scripts/usage'
import { walkthroughs } from '../scripts/walkthroughs'

const languages = 'docs/research/2026-12-17-reuse-options/languages.json'
declare const data: Audit['directory'] & { walkthroughs: ReturnType<typeof walkthroughs>, rust: string[] }
export { data }

export default defineLoader({
  watch: ['audit/*.json', 'library/src/*.json', 'plan.json', 'inventory.json',
    'implementation/sources/*.json', 'implementation/additions/*/component.json',
    'implementation/launch/order.json', 'implementation/graph.json',
    'implementation/tools/presentation.mjs', 'implementation/integration/skill-links.json',
    'implementation/integration/groups.json', 'implementation/integration/methods.json']
    .map(p => '../../../' + research + '/' + p).concat('../../../' + languages, '../../public/directory.json', '../../diagrams/walkthroughs/*.json'),
  load() {
    const root = resolve('../..')
    const { directory } = catalog(root)
    const choices: {id:string, primary:string}[] = JSON.parse(readFileSync(resolve(root, languages), 'utf8'))
    const rust = directory.rows.filter(row => choices.some(c => c.id === row.id && c.primary === 'Rust')).map(row => row.slug)
    return { ...directory, walkthroughs: walkthroughs(root, directory), rust }
  }
})
