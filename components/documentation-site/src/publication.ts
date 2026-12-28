/** Evidence from one VitePress build. Use the website commit, independently of the pinned API input. */
export type SiteBuild = { revision: string, pages: Readonly<Record<string, string>> }

type Observation = SiteBuild & { origin: 'preview' | 'production', status: number }
const commit = (value: string) => typeof value === 'string' && /^[0-9a-f]{40}$/.test(value) && value !== '0'.repeat(40)

function pageMap(value: unknown): value is SiteBuild['pages'] {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false
  const proto = Object.getPrototypeOf(value)
  return (proto === Object.prototype || proto === null) && Object.entries(value).every(([name, hash]) =>
    name.trim() !== '' && typeof hash === 'string' && hash.trim() !== '')
}

/**
 * Read the website revision and VitePress's page hashes without running the embedded script.
 * @returns Undefined if either record is absent, repeated or malformed.
 */
export function readPublication(source: string): SiteBuild | undefined {
  const html = source.replace(/<!--[\s\S]*?(?:-->|$)/g, ' ')
  const assignment = '__VP_HASH_MAP__'
  if (html.indexOf(assignment) !== html.lastIndexOf(assignment)) return
  const revisions = html.matchAll(/<meta name="aiur-revision" content="([^"]*)"\s*\/?>/g)
  const revision = revisions.next().value?.[1]
  if (!revision || !commit(revision) || !revisions.next().done) return
  const marker = '<script>window.__VP_HASH_MAP__=JSON.parse('
  const at = html.indexOf(marker)
  if (at < 0) return
  const start = at + marker.length
  const end = html.indexOf('</script>', start)
  if (end < 0) return

  // The emitted string literal encodes compact JSON. A round trip rejects repeated page keys.
  const data = html.slice(start, end)
  const encoded = /^("(?:[^"\\]|\\.)*")\)(?:;window\.__VP_SITE_DATA__=JSON\.parse\("(?:[^"\\]|\\.)*"\))?;?$/.exec(data)?.[1]
  if (!encoded) return
  try {
    const raw = JSON.parse(encoded)
    const pages: unknown = JSON.parse(raw)
    if (pageMap(pages) && Object.keys(pages).length && JSON.stringify(pages) === raw) return { revision, pages }
  } catch {
    return
  }
}

/**
 * Compare a reviewed build to one independent HTTP observation. The caller establishes the origin.
 * @returns Verified for identical production content, stale for a mismatch, unverified without evidence.
 */
export function publication(build: SiteBuild, observed?: Observation): 'verified' | 'stale' | 'unverified' {
  if (!observed || observed.origin !== 'production' || observed.status !== 200 ||
      !commit(build.revision) || !commit(observed.revision) || !pageMap(build.pages) || !pageMap(observed.pages)) {
    return 'unverified'
  }
  const names = Object.keys(build.pages)
  if (!names.length) return 'unverified'
  if (build.revision !== observed.revision || names.length !== Object.keys(observed.pages).length) return 'stale'
  return names.every(name => Object.hasOwn(observed.pages, name) && build.pages[name] === observed.pages[name])
    ? 'verified' : 'stale'
}
