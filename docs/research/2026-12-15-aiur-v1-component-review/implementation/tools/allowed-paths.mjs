import { extname } from 'node:path'

export function allowedPaths(t) {
  const [owner]=t.owner_paths
  const suffix=extname(owner)
  const allowed=new Set([owner])
  if (/^\.(?:[mc]?ts|tsx|rs|js|mjs)$/.test(suffix) && !/\.(test|spec)\./.test(owner))
    allowed.add(owner.slice(0,-suffix.length)+'.test'+suffix)
  return allowed
}
