// Explain what one change adds to a code base, from saved tool output. No network, no build and no source parser.
import { readFileSync } from 'node:fs'
import { inspectEdges, type Graph } from '../src/dependencies.ts'
import { compareTrees, type File, type Generated } from '../src/growth.ts'
import { inspectOwners, type Ownership } from '../src/ownership.ts'

/** What one tool saw at both revisions. It names them, so output of another change cannot slip in. */
export type Part<T> = { base: string, head: string, before: T, after: T }
/** Two places that a similarity tool found alike at the head. */
export type Similar = { places: readonly { path: string, line: number }[] }
/**
 * The saved output for one change. A part that did not run is left out.
 * The owner of a file comes from `owners` alone, also for the imports. `base` is null without a merge base.
 */
export type Change = {
  base: string | null, head: string
  owners?: Part<readonly Ownership[]>
  graph?: Part<Omit<Graph, 'owners'>>
  files?: Part<readonly File[]> & { generated: readonly Generated[] }
  similar?: { base: string, head: string, pairs: readonly Similar[] }
}

/** One finding with links into the head, as path#Lline where only one line fits. */
export type Finding = { text: string, at: string[] }
export type ChangeReview =
  | { kind: 'missingBase' | 'mixedRevisions' }
  | {
    kind: 'blocked' | 'incomplete' | 'needsReader' | 'clean', base: string, head: string
    violations: Finding[] // new in this change
    unsure: Finding[] // a gap in the base may have hidden these before
    advice: Finding[] // for a reader. It never blocks and never excuses a violation.
    baseline: Finding[] // was there before
    gaps: string[]
    lines?: { added: number, removed: number, moved: number }
  }

const commit = (id: unknown) => typeof id === 'string' && /^(?:[a-f0-9]{40}|[a-f0-9]{64})$/.test(id)

// The strongest single match, as inspectOwners reads it. A tie or no match gives no owner.
function ownersOf(rows: readonly Ownership[]) {
  return Object.fromEntries(rows.flatMap(({ path, matches }) => {
    const best = Math.max(...matches.map(match => match.specificity))
    const [owner, ...others] = new Set(matches.filter(match => match.specificity === best).map(match => match.owner))
    return owner === undefined || others.length ? [] : [[path, owner]]
  }))
}

/**
 * Join the ownership, import and growth checks of one change.
 * A new violation blocks, whatever else is unknown. Similar code only asks for a reader.
 * @throws If a revision is not a full commit ID, or a list names a path twice.
 */
export function reviewChange({ base, head, owners, graph, files, similar }: Change): ChangeReview {
  // Two missing revisions are equal, too. So check them before anything is compared.
  if (!commit(head) || base !== null && !commit(base)) throw new TypeError('Name both revisions by their full commit ID')
  if (base === null) return { kind: 'missingBase' }
  if ([owners, graph, files, similar].some(part => part && (part.base !== base || part.head !== head))) return { kind: 'mixedRevisions' }
  const violations: Finding[] = [], unsure: Finding[] = [], advice: Finding[] = [], baseline: Finding[] = [], gaps: string[] = []

  const texts = new Map(files?.after.map(({ path, text }) => [path, text]))
  function link(path: string, word: string) {
    // A comment can hold the same text. Name a line only if there is no other one.
    const lines = (texts.get(path) ?? '').split('\n').flatMap((row, i) => row.includes(word) ? [i + 1] : [])
    return lines.length === 1 ? path + '#L' + lines[0] : path
  }

  if (owners) {
    const found = inspectOwners({ base: owners.before, head: owners.after })
    for (const [list, into] of [[found.violations, violations], [found.baseline, baseline]] as const) for (const { path, kind, owners } of list)
      into.push({ text: kind === 'unowned' ? 'No owner' : 'Two owners claim this file: ' + owners.join(', '), at: [path] })
    // A new file that the ownership tool never saw would look fine.
    const seen = new Set(owners.after.map(row => row.path))
    for (const { path } of files?.after ?? []) if (!seen.has(path)) gaps.push(path + ' is missing in the ownership list')
  } else gaps.push('Ownership was not checked')

  if (graph) {
    const now = { ...graph.after, owners: ownersOf(owners?.after ?? []) }
    const found = inspectEdges({ base: { ...graph.before, owners: ownersOf(owners?.before ?? []) }, head: now })
    const edge = ({ from, to, consumer, owner }: typeof found.baseline[number]) => ({ text: consumer + ' imports ' + to + ', a private file of ' + owner,
      at: now.imports.filter(row => row.from === from && row.to === to).map(row => link(from, row.as)) })
    for (const [{ violations: edges, duplicates, cycles }, into] of [[found, violations], [found.unsure, unsure]] as const) {
      into.push(...edges.map(edge))
      for (const { id, major, declarations } of duplicates) into.push({ text: id + ' version ' + major + ' has ' + declarations.length + ' implementations', at: declarations.map(({ file }) => link(file, id)) })
      for (const { from, to } of cycles) into.push({ text: from + ' and ' + to + ' now depend on each other', at: now.imports.filter(row => now.owners[row.from] === from && now.owners[row.to ?? ''] === to).map(row => link(row.from, row.as)) })
    }
    baseline.push(...found.baseline.map(edge))
    gaps.push(...found.gaps)
  } else gaps.push('Imports were not checked')

  let lines
  if (files) {
    const { parent, drift, unverified } = compareTrees({ parent: files.before, release: null, head: files.after, generated: files.generated })
    lines = { added: parent.added, removed: parent.removed, moved: parent.moved }
    for (const { path, actual } of drift) violations.push({ text: actual === null ? 'The generated file is missing' : 'The generated file differs from its recipe', at: [path] })
    for (const path of unverified) gaps.push(path + ' is generated, and its recipe did not run')
    for (const path of parent.uncounted) advice.push({ text: 'This file was not read, so its lines are not counted', at: [path] })
  } else gaps.push('Files were not compared')

  if (!similar) advice.push({ text: 'Nobody looked for similar code', at: [] })
  for (const { places } of similar?.pairs ?? []) advice.push({ text: 'Similar code. Check first whether both treat unknown data in the same way. They may have to stay apart', at: places.map(({ path, line }) => path + '#L' + line) })

  const kind = violations.length ? 'blocked' : gaps.length || unsure.length ? 'incomplete' : advice.length ? 'needsReader' : 'clean'
  return { kind, base, head, violations, unsure, advice, baseline, gaps, ...(lines && { lines }) }
}

/** The review as plain lines. A path can hold any character, so control and direction characters are written out. */
export function show(review: ChangeReview): string[] {
  const rows: string[] = []
  if ('gaps' in review) {
    const { kind, lines, gaps } = review
    rows.push(kind + ' · ' + review.base + ' to ' + review.head)
    for (const [title, list] of [['New', review.violations], ['Unsure', review.unsure], ['For a reader', review.advice], ['Already there', review.baseline]] as const)
      for (const { text, at } of list) rows.push(title + ' · ' + [text, ...at].join(' · '))
    rows.push(...gaps.map(gap => 'Unknown · ' + gap), lines ? `Lines · ${lines.added} added, ${lines.removed} removed, ${lines.moved} moved` : 'Lines · unknown')
  } else if (review.kind === 'missingBase') rows.push('missingBase · There is no merge base, so nothing was compared and growth is unknown')
  else rows.push('mixedRevisions · The saved results belong to different revisions. Run the tools again')
  return rows.map(row => row.replace(/[\x00-\x1f\x7f-\x9f\u200e\u200f\u2028-\u202e\u2066-\u2069]/g, char => '\\u' + char.charCodeAt(0).toString(16).padStart(4, '0')))
}

if (import.meta.main) {
  try {
    const review = reviewChange(JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(readFileSync(0))))
    console.log(show(review).join('\n'))
    process.exitCode = review.kind === 'blocked' ? 1 : ['clean', 'needsReader'].includes(review.kind) ? 0 : 2
  } catch {
    console.error('Expected the saved output for one change as JSON on stdin.')
    process.exitCode = 2
  }
}
