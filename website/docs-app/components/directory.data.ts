import { defineLoader } from 'vitepress'
import { resolve } from 'node:path'
import { readFileSync } from 'node:fs'
import { research, type Audit } from '../scripts/audit'
import { catalog } from '../scripts/usage'
import { walkthroughs } from '../scripts/walkthroughs'

const languages = 'docs/research/2026-12-17-reuse-options/languages.json'
type Scope = {factory:string, product:string|null, guard:string, boundary:'code'|'skill'|'both'}
declare const data: Audit['directory'] & {
  walkthroughs: ReturnType<typeof walkthroughs>, rust: string[], scopes: Record<string,Scope>
}
export { data }

export default defineLoader({
  watch: ['audit/*.json', 'library/src/*.json', 'plan.json', 'inventory.json',
    'implementation/sources/*.json', 'implementation/additions/*/component.json',
    'implementation/launch/order.json', 'implementation/graph.json',
    'implementation/tools/presentation.mjs', 'implementation/integration/skill-links.json',
    'implementation/integration/groups.json', 'implementation/integration/scopes.json', 'implementation/integration/methods.json']
    .map(p => '../../../' + research + '/' + p).concat('../../../' + languages, '../../public/directory.json', '../../diagrams/walkthroughs/*.json'),
  load() {
    const root = resolve('../..')
    const { directory } = catalog(root)
    const choices: {id:string, primary:string}[] = JSON.parse(readFileSync(resolve(root, languages), 'utf8'))
    const rust = directory.rows.filter(row => choices.some(c => c.id === row.id && c.primary === 'Rust')).map(row => row.slug)
    const scopes:Record<string,Scope> = JSON.parse(readFileSync(resolve(root,research,'implementation/integration/scopes.json'),'utf8'))
    for (const group of directory.groups) {
      if (!scopes[group.slug]?.factory || !scopes[group.slug]?.guard) throw Error('Missing use cases for '+group.name)
    }
    return { ...directory, walkthroughs: walkthroughs(root, directory), rust, scopes }
  }
})
