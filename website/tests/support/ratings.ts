import { readFileSync } from 'node:fs'

// Standalone cards declare a rating. Groups average their public tools.
export const directory: typeof import('../../public/directory.json') =
  JSON.parse(readFileSync(new URL('../../public/directory.json', import.meta.url), 'utf8'))

const levels = new Map(directory.components.map(tool => [tool.id, tool.level]))
export const ratings = directory.groups.map(({ name, category, members, capability }) => {
  const total = members.reduce((sum, id) => sum + levels.get(id)!, 0)
  const level = capability?.level ?? Math.round(total / members.length)
  return { id: capability?.id ?? members[0], name, category, level, label: directory.levels[level - 1] }
})
