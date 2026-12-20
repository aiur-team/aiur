import { defineLoader } from 'vitepress'
import { resolve } from 'node:path'
import { assemble } from '../scripts/audit'
import { researchSeparator } from '../scripts/research-copy'
import { change, loadOptions, range, routes, roles, describeLanguage } from '../../../docs/research/2026-12-17-reuse-options/reuse.mts'

function summarize() {
  const root = resolve('../..')
  const owners = new Map(assemble(root).directory.rows.map(o => [o.id, o]))
  return loadOptions(root).map(r => {
    const { name, slug, aliases } = owners.get(r.id)!
    return {
      id: r.id, name, slug, aliases, route: r.route, meaning: routes[r.route],
      tools: r.tools.map(t => t.name), factory: r.factory.name.split(researchSeparator),
      role: r.language.bash, label: roles[r.language.bash], primary: r.language.primary,
      implementation: describeLanguage(r.language).split(researchSeparator),
      direct: range(r.direct), reuse: range(r.reuse), delta: change(r),
      high: r.reuse[1], confidence: r.confidence
    }
  })
}

declare const data: ReturnType<typeof summarize>
export { data }

export default defineLoader({
  watch: ['../../../docs/research/2026-12-17-reuse-options/records/*.json',
    '../../../docs/research/2026-12-17-reuse-options/languages.json'],
  load: () => summarize()
})
