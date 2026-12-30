type Files = { ticket: string, paths: string[] }
type Clues = { title: string, identifiers: Set<string>, exact: ReadonlyMap<string, unknown> }
type Suggestion = {
  file: string, reason: 'name in title' | 'identifier in issue' | 'same parent',
  pulls: string[], merges?: string[]
}

// Match complete compound names. A path, URL or dotted basename in prose cannot
// suggest a different directory merely because it contains the same words.
function words(text: string) {
  return text.replace(/([a-z])([A-Z])/g, '$1 $2').toLowerCase().split(/[-_ ]+/)
}

function fileKey(file: string) {
  const stem = /^([a-z][a-z_-]*)\.[a-z]\w{0,15}$/i.exec(file.split('/').at(-1)!)?.[1]
  if (!stem) return
  const parts = words(stem)
  return { stem: stem.toLowerCase(), parts, key: parts.join('') }
}

function index(changes: Files[]) {
  const byFile = new Map<string, string[]>()
  for (const { ticket, paths } of changes) for (const path of new Set(paths)) {
    const tickets = byFile.get(path) ?? []
    tickets.push(ticket)
    byFile.set(path, tickets)
  }
  return byFile
}

/** @internal Private questions about open PRs. Never participate in overlap ranking or admission. */
export function suggestFiles(clues: Clues, open: Files[], history: Files[], common: ReadonlySet<string>) {
  const files = index(open), past = index(history), names = new Map<string, string | null>()
  const repeated: Suggestion[] = [], guesses: Suggestion[] = []
  const title = (clues.title.length <= 1024 ? clues.title : '').split(/["'`(),;\s]+/).map(word =>
    /^[a-z_-]+[.!?]?$/i.test(word) ? words(word.replace(/[.!?]$/, '')).join(' ') : '|')
  const phrase = ' ' + title.join(' ') + ' '
  for (const file of files.keys()) {
    const key = fileKey(file)?.key
    if (key) names.set(key, names.has(key) ? null : file)
  }
  for (const [file, tickets] of files) {
    if (clues.exact.has(file)) continue
    const pulls = tickets.slice(0, 3), merges = past.get(file)
    if (merges && merges.length >= 2) {
      repeated.push({ file, pulls, reason: 'same parent', merges: merges.slice(0, 2) })
      continue
    }
    const name = fileKey(file)
    if (!name || names.get(name.key) !== file) continue
    const specific = new Set(name.parts.filter(word => word.length >= 4 && !common.has(word)))
    if (specific.size < 2) continue
    if (phrase.includes(' ' + name.parts.join(' ') + ' ')) guesses.push({ file, pulls, reason: 'name in title' })
    else if (clues.identifiers.has(name.stem)) guesses.push({ file, pulls, reason: 'identifier in issue' })
  }
  return [...repeated, ...guesses].slice(0, 3)
}
