import type { publicCatalog } from './catalog.ts'

type Catalog = ReturnType<typeof publicCatalog>
type Row = Catalog['searchRows'][number]
type Release = Pick<Row, 'package' | 'operation' | 'major' | 'version' | 'digest'>
type Rule = { href: string, revision: string, text: string }
type Section = {
  release: Release, product: string, href: string, search: string
  skill?: { operation: string, major: number, guide: string }
  cli?: string, api?: string
  /** Omit only when this claim cites no revision-specific rule. */
  pins?: readonly { selected: Rule, linked: Rule }[]
}

/**
 * Use the same frozen public catalog, product prefixes and rendered headings as the site build.
 * URLs are local paths relative to the docs base. A section names one operation's exact release
 * and heading. Supply the selected and linked rule sections for current claims only.
 */
export type RouteInput = {
  catalog: Catalog
  /** All routes from the build output, including guides outside the component catalog. */
  rendered: readonly { path: string, headings: readonly string[] }[]
  products: readonly { id: string, prefix: string }[]
  sections: readonly Section[]
  aliases: readonly { from: string, to: string }[]
}

const text = (value: unknown): value is string => typeof value === 'string' && value.trim() !== '' && value.isWellFormed()
const slug = /^[A-Za-z0-9_~-][A-Za-z0-9._~-]*$/

function key(release: Release) {
  const { package: name, operation, major, version, digest } = release
  if (![name, operation, version, digest].every(text) || !Number.isSafeInteger(major)) throw Error('wrong_release')
  return JSON.stringify([name, operation, major, version, digest])
}

// VitePress clean URLs. Keep fragments distinct and reject paths that need decoding or normalization.
function page(url: string) {
  if (!text(url)) throw Error('invalid_url')
  const [path, anchor, ...extra] = url.split('#')
  if (!path.startsWith('/') || extra.length || (anchor !== undefined && !slug.test(anchor))) throw Error('invalid_url')
  const parts = path.slice(1).split('/')
  if (parts.at(-1) === '') parts.pop()
  if (!parts.every(part => slug.test(part)) || /^(?:index|.*\.html)$/i.test(parts.at(-1) ?? '')) throw Error('invalid_url')
  return '/' + parts.join('/')
}

function address(url: string) {
  return page(url) + (url.includes('#') ? url.slice(url.indexOf('#')) : '')
}

function buildIndex(rendered: RouteInput['rendered']) {
  const pages = new Set<string>(), headings = new Set<string>()
  for (const { path, headings: ids } of rendered) {
    const route = page(path)
    if (path.includes('#') || pages.has(route)) throw Error('ambiguous_page')
    pages.add(route)
    for (const id of ids) {
      const anchor = route + '#' + id
      if (!text(id) || /[\s#\p{Cc}]/u.test(id) || headings.has(anchor)) throw Error('invalid_heading')
      headings.add(anchor)
    }
  }
  return { pages, headings }
}

function productIndex(products: RouteInput['products']) {
  const prefixes = new Map<string, string>(), ids = new Set<string>()
  for (const { id, prefix } of products) {
    if (!text(id) || !text(prefix) || !/^\/(?:[A-Za-z0-9_-]+\/)?$/.test(prefix) ||
        prefixes.has(prefix) || ids.has(id)) throw Error('invalid_product')
    prefixes.set(prefix, id)
    ids.add(id)
  }
  const root = prefixes.get('/')
  if (!root) throw Error('missing_product')
  return (path: string) => prefixes.get('/' + path.split('/')[1] + '/') ?? root
}

function redirectsFor(aliases: RouteInput['aliases'], product: (path: string) => string,
  built: ReturnType<typeof buildIndex>, targets: Map<string, string>) {
  const next = new Map<string, string>()
  for (const alias of aliases) {
    const from = address(alias.from), to = address(alias.to)
    if (built.headings.has(from) || built.pages.has(from)) throw Error('shadowed_page')
    if (next.has(from) && next.get(from) !== to) throw Error('ambiguous_alias')
    if (product(page(from)) !== product(page(to))) throw Error('cross_product')
    next.set(from, to)
  }
  const resolved = new Map<string, string>()
  for (const start of next.keys()) {
    const path = new Set<string>()
    let link = start
    while (next.has(link) && !resolved.has(link)) {
      if (path.has(link)) throw Error('alias_cycle')
      path.add(link)
      link = next.get(link)!
    }
    const target = resolved.get(link) ?? targets.get(link)
    if (!target) throw Error('missing_heading')
    for (const from of path) resolved.set(from, target)
  }
  return resolved
}

function checkPins(pins: Section['pins'] = []) {
  for (const { selected, linked } of pins) {
    const { href, revision, text: expected } = selected
    const [location, anchor, ...extra] = text(href) ? href.split('#') : []
    if (!location || !anchor || !slug.test(anchor) || extra.length || !text(revision) || !text(expected) ||
        linked.href !== href || linked.revision !== revision || linked.text !== expected) throw Error('stale_pin')
  }
}

/**
 * Resolve old links directly to current headings and check every supplied discovery surface.
 * @param input - One static build. Publication requires a catalog with no unresolved problems.
 * @returns Sorted redirects, catalog targets with original CLI and API links, and ordered walkthrough destinations.
 * @throws If a destination is missing, ambiguous, outside its product or inconsistent with the selected release.
 */
export function resolvePublicRoutes(input: RouteInput) {
  const { catalog, sections, products, aliases } = input
  if (catalog.problems.length || !catalog.searchRows.length) throw Error('invalid_catalog')
  const product = productIndex(products)
  const rows = new Map(catalog.searchRows.map(row => [key(row), row]))
  const built = buildIndex(input.rendered)
  const pages = new Map<string, string>(), headings = new Map<string, string>()
  const byRow = new Map<Row, Section>()
  for (const section of sections) {
    const { release, product: expected, href, search, skill, cli, api, pins } = section
    const row = rows.get(key(release))
    if (!row || byRow.has(row)) throw Error('wrong_release')
    const path = page(href)
    if (product(path) !== expected) throw Error('cross_product')
    const anchor = address(href)
    if (!built.headings.has(anchor)) throw Error('missing_heading')
    if (headings.has(anchor)) throw Error('invalid_heading')
    const component = JSON.stringify([row.group, row.component])
    if (pages.has(path) && pages.get(path) !== component) throw Error('ambiguous_page')
    pages.set(path, component)
    headings.set(anchor, href)
    checkPins(pins)
    byRow.set(row, { release: row, product: expected, href, search, skill, cli, api })
  }
  for (const { operations } of catalog.pages) {
    const paths = new Set(operations.map(row => byRow.has(row) ? page(byRow.get(row)!.href) : undefined))
    if (paths.has(undefined) || paths.size !== 1) throw Error('missing_page')
  }

  const resolved = redirectsFor(aliases, product, built, headings)
  const redirects = [...resolved.keys()].sort().map(from => Object.freeze({ from, to: resolved.get(from)! }))
  const targets = catalog.searchRows.map(row => {
    const { href, product: productId, search, skill, cli, api } = byRow.get(row)!
    const matches = (link: string) => (resolved.get(address(link)) ?? headings.get(address(link))) === href
    function reference(link: string | undefined) {
      if (link === undefined || matches(link)) return true
      const anchor = address(link)
      return built.headings.has(anchor) && !headings.has(anchor) && product(page(link)) === productId
    }
    if (!matches(search) || !reference(cli) || !reference(api)) throw Error('wrong_target')
    if (skill !== undefined && (skill.operation !== row.operation || skill.major !== row.major || !matches(skill.guide)))
      throw Error('wrong_skill')
    return Object.freeze({ row, product: productId, href, search: href, skill: skill && href, cli, api })
  })
  const walkthroughs = catalog.walkthroughs.map(({ group, steps }) =>
    Object.freeze({ group, steps: Object.freeze(steps.map(row => byRow.get(row)!.href)) }))
  return Object.freeze({
    redirects: Object.freeze(redirects), targets: Object.freeze(targets), walkthroughs: Object.freeze(walkthroughs),
  })
}
