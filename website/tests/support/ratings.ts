import { readFileSync } from 'node:fs'

// Both suites derive the expected group rating directly from the public tool inputs.
export const directory: typeof import('../../public/directory.json') =
  JSON.parse(readFileSync(new URL('../../public/directory.json', import.meta.url), 'utf8'))

const levels = new Map(directory.components.map(tool => [tool.id, tool.level]))
export const ratings = directory.groups.map(({ name, category, members }) => {
  const total = members.reduce((sum, id) => sum + levels.get(id)!, 0)
  const level = Math.round(total / members.length)
  return { id: members[0], name, category, level, label: directory.levels[level - 1] }
})
