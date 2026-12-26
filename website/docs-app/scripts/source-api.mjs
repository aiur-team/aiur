import { readFileSync } from 'node:fs'

/** Keep the declaration counts on the guide. Vite emits each owner's details as a separate chunk. */
export function sourceApi(path) {
  const catalog = 'virtual:aiur-api'
  const { files } = JSON.parse(readFileSync(path, 'utf8'))
  const owners = Object.groupBy(files, file => file.path.split('/')[1])
  const modules = new Map(), routes = []
  for (const [owner, rows] of Object.entries(owners)) {
    if (!/^[a-z][a-z0-9-]*$/.test(owner)) throw Error('Unexpected source API owner')
    const id = catalog + '-' + owner
    const count = rows.reduce((n, row) => n + row.entries.length, 0)
    modules.set(id, 'export default ' + JSON.stringify(rows))
    routes.push(JSON.stringify(owner) + ':{ count:' + count + ', load: () => import(' + JSON.stringify(id) + ') }')
  }
  modules.set(catalog, 'export default {' + routes.join(',') + '}')
  return {
    name: 'aiur:source-api',
    resolveId(id) { if (modules.has(id)) return '\0' + id },
    load(id) {
      if (id.startsWith('\0' + catalog)) return modules.get(id.slice(1))
    },
  }
}
