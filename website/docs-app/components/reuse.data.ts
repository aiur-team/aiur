import { defineLoader } from 'vitepress'
import { resolve } from 'node:path'
import { assemble } from '../scripts/audit'
import { change, loadOptions, range, routes } from '../../../docs/research/2026-12-17-reuse-options/reuse.mts'

function summarize() {
  const root = resolve('../..')
  const owners = new Map(assemble(root).directory.rows.map(o => [o.id, o]))
  return loadOptions(root).map(r => {
    const { name, slug } = owners.get(r.id)!
    return {
      id: r.id, name, slug, route: r.route, meaning: routes[r.route],
      tools: r.tools.map(t => t.name), factory: r.factory.name,
      direct: range(r.direct), reuse: range(r.reuse), delta: change(r),
      high: r.reuse[1], confidence: r.confidence
    }
  })
}

declare const data: ReturnType<typeof summarize>
export { data }

export default defineLoader({
  watch: ['../../../docs/research/2026-12-17-reuse-options/records/*.json'],
  load: () => summarize()
})
