// Release identity only. The account must also offer this exact model.
const families = ['astra', 'fable', 'opus']
const astra = /^gpt-([1-9]\d{0,3})(?:\.(0|[1-9]\d{0,3}))?-astra$/
const claude = /^claude-(fable|opus)-[1-9]\d{0,3}(?:-(?:0|[1-9]\d{0,3}))?$/

/** Return the official release catalog URL for a supported family. */
export function providerURL(family) {
  if (!families.includes(family)) throw Error('Choose Astra, Fable or Opus.')
  return family === 'astra' ? 'https://developers.openai.com/codex/models.md'
    : 'https://platform.claude.com/docs/en/about-claude/models/overview.md'
}

function requireCatalog(ok) {
  if (!ok) throw Error('Missing or ambiguous model catalog. Check the official release list.')
}

function astraRelease(markdown) {
  const versions = new Map()
  for (const part of markdown.split(/^[ \t]*<ModelDetails(?=\s)/m).slice(1)) {
    const end = part.indexOf('/>')
    requireCatalog(end >= 0)
    const tag = part.slice(0, end)
    // Consume quoted attribute values whole so descriptions cannot supply a slug.
    const attrs = tag.matchAll(/"[^"]*"|'[^']*'|\s+slug\s*=\s*"([a-z0-9.-]+)"(?=\s|$)/g)
    const id = [...attrs].find(m => m[1])?.[1]
    requireCatalog(id && tag.match(/\s+slug\b/g)?.length === 1)
    if (!id.includes('astra')) continue
    const match = id.match(astra)
    requireCatalog(match)
    const version = Number(match[1]) * 10_000 + Number(match[2] ?? 0)
    requireCatalog(!versions.has(version))
    versions.set(version, id)
  }
  requireCatalog(versions.size)
  return versions.get(Math.max(...versions.keys()))
}

/** Select the current release ID from the supplied catalog or reject missing or ambiguous evidence. */
export function discover(family, markdown) {
  providerURL(family)
  requireCatalog(typeof markdown === 'string')
  // Ignore example blocks and older lineups if the current release disappears.
  markdown = markdown.replace(/<!--[\s\S]*?-->|^[ \t]*(```|~~~)[^\n]*\n[\s\S]*?^[ \t]*\1[ \t]*\r?$/gm, '')
    .split(/^#{1,6} (?:Additional models|All models|Deprecated Codex models)\s*$/mi)[0]
  if (family === 'astra') return astraRelease(markdown)
  const rows = markdown.split(/\r?\n/).filter(line => /^\s*\|\s*Claude API ID\s*\|/.test(line))
  requireCatalog(rows.length === 1)
  const cells = rows[0].trim().split('|').slice(2)
  requireCatalog(cells.pop() === '')
  const ids = cells.map(cell => cell.trim().match(/^`(claude-[a-z0-9-]+)`$/)?.[1])
  requireCatalog(ids.every(Boolean))
  const matches = ids.filter(id => id.startsWith('claude-' + family))
  requireCatalog(matches.length === 1 && claude.test(matches[0]))
  return matches[0]
}

/** Recognize the family of a versioned model ID. This check alone cannot establish freshness. */
export function familyOf(model) {
  return typeof model === 'string' && (astra.test(model) ? 'astra' : model.match(claude)?.[1])
}

/**
 * Require an approved family and an exact match with its current catalog release.
 * @param readText - Fetch public release metadata without sending account credentials.
 */
export async function enforceModel(model, allowed, readText) {
  const family = familyOf(model)
  if (!family) throw Error('Switch to the current Codex Astra, Claude Fable or Claude Opus in your own app. Recheck before working.')
  if (!Array.isArray(allowed) || !allowed.includes(family) || !allowed.every(f => families.includes(f)))
    throw Error('Check the project’s allowed model families.')
  let markdown
  try { markdown = await readText(providerURL(family)) }
  catch { throw Error('Model catalog unavailable. Retry when online.') }
  const latest = discover(family, markdown)
  if (model !== latest) throw Error('This task requires ' + latest + '. Update the model and retry.')
  return { family, model }
}
