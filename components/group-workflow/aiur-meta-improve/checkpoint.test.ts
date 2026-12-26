import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import { checkpoint, type Finding } from '../../../docs/formal/BO-19/plan.mts'
import { advance, type Step } from '../graph.ts'

const guide = readFileSync(new URL('./SKILL.md', import.meta.url), 'utf8')
type Row = Record<string, string>
// Two names, not one text, so 'a b' and 'c' are not 'a' and 'b c'.
const idOf = (row: Row) => JSON.stringify([row.Project, row.Finding])

/** The rows of the only table in one section of the guide. */
function table(heading: string, text = guide): Row[] {
  const section = text.split('\n## ' + heading + '\n')[1]?.split('\n## ')[0] ?? assert.fail('No section ' + heading)
  const [names, line, ...rows] = section.split('\n').filter(row => row.startsWith('|')).map(row => row.slice(1, -1).split('|').map(cell => cell.trim().replaceAll('`', '')))
  assert.ok(line?.every(cell => /^-+:?$/.test(cell)) && rows.length, heading)
  assert.ok(rows.every(row => row.length === names.length && !row.every(cell => /^-+:?$/.test(cell))), 'One table in ' + heading)
  return rows.map(row => Object.fromEntries(row.map((cell, i) => [names[i], cell])))
}

// What the words in the two decision tables mean. An unknown phrase fails, so the guide cannot change its rule unnoticed.
const phrases: Record<string, (row: Row) => boolean> = {
  '0 or unknown': row => !(Number(row['Used the fix']) > 0),
  '1 or more': row => Number(row['Used the fix']) > 0,
  'Any': () => true,
  'Gone': row => row.Problem === 'gone',
  'Still there': row => row.Problem === 'still there',
  'Not measured': row => !['gone', 'still there'].includes(row.Problem),
}
const sets: Record<string, (readings: string[]) => boolean> = {
  'All gone': all => all.length > 0 && all.every(reading => reading === 'gone'),
  'Some still there, none gone': all => all.includes('still there') && !all.includes('gone'),
  'Anything else': () => true,
}
const known = <T>(meaning: Record<string, T>, phrase: string) => meaning[phrase] ?? assert.fail('Unknown phrase ' + phrase)

/** Rule 3 of the guide. Another window leaves the finding and its owner, but no reading. */
function inWindow(rows: Row[], window = 'W2') {
  const found = new Set(rows.filter(row => row.Window === window).map(idOf))
  return rows.flatMap(row => row.Window === window ? [row] : found.has(idOf(row)) ? [] : [{ ...row, 'Used the fix': 'unknown', Problem: 'none' }])
}

/** A simulated reader. It takes every verdict from the tables of the guide. */
function follow(rows: Row[], text = guide) {
  const readings = table('Read each copy', text), verdicts = table('Give one verdict', text)
  const first = (rules: Row[], fits: (rule: Row) => boolean) => rules.find(fits) ?? assert.fail('No rule fits')
  return [...Map.groupBy(rows, idOf).values()].map(copies => {
    // Rule 4 of the guide. Without an order nobody knows which copy is newest.
    const ordered = copies.every(row => /^[1-9]\d*$/.test(row.Revision)), newest = Math.max(...copies.map(row => Number(row.Revision)))
    const current = copies.filter(row => Number(row.Revision) === newest)
    const read = !ordered ? ['missing'] : current.map(row => first(readings, rule =>
      known(phrases, rule['Attempts that used the fix'])(row) && known(phrases, rule['Problem in the window'])(row)).Reading)
    const owners = [...new Set(copies.map(row => row.Owner))]
    return { Project: copies[0].Project, Finding: copies[0].Finding, Owner: owners.length === 1 ? owners[0] : 'conflict',
      Verdict: first(verdicts, rule => known(sets, rule['Readings of the newest revision'])(read)).Verdict }
  })
}

/** The same rows in the reference model of BO-19, which was written without this guide. */
function model(rows: Row[], asked = new Set<string>()) {
  const result = checkpoint(rows.map((row): Finding => ({ project: row.Project, finding: row.Finding, owner: row.Owner, version: Number(row.Revision),
    exposed: row['Used the fix'] === 'unknown' ? undefined : Number(row['Used the fix']),
    nextWindow: row.Problem === 'gone' || row.Problem === 'still there' ? row.Problem : undefined })), asked)
  assert.ok(result !== 'invalid')
  return result.map(({ key, owner, check, ask }) => {
    const [Project, Finding] = JSON.parse(key) as string[]
    return { Project, Finding, Owner: owner, Verdict: check, ask }
  })
}
const short = (rows: { Project?: string, Finding?: string, Owner?: string, Verdict?: string }[]) =>
  rows.map(({ Project, Finding, Owner, Verdict }) => [Project, Finding, Owner, Verdict].join(' · ')).sort()
const saved = () => inWindow(table('Compare a saved window')), corrected = () => inWindow(table('Replay a correction'))

test('two copies have one owner in each project, and a missing window stays open', () => {
  // Written by hand from the ticket. The same finding ID in another project is another finding.
  const expected = ['aiur · repeated-setup · runner-owner · verified', 'atlas · late-review · atlas-owner · open', 'atlas · repeated-setup · atlas-owner · failed']
  assert.deepEqual(short(follow(saved())), expected)
  assert.deepEqual(short(table('Read the result')), expected)
  assert.deepEqual(short(model(saved())), expected)
  for (const project of ['aiur', 'atlas']) assert.equal(saved().filter(row => row.Project === project && row.Finding === 'repeated-setup').length, 2)
  // Without the rule for the window, the older good result would look like a fix.
  assert.equal(short(follow(table('Compare a saved window')))[1], 'atlas · late-review · atlas-owner · verified')
  // A good W1 next to a failed W2 does not help either.
  const both = [...table('Compare a saved window'), { ...saved()[2], Window: 'W1', Revision: '9', Problem: 'gone' }]
  assert.deepEqual(short(follow(inWindow(both))), expected)
  // A timer and two readers in any order, and a repeated copy, change nothing.
  assert.deepEqual(short(follow([...saved(), ...saved()].reverse())), expected)
})

test('an unclear revision stays open, and names with spaces stay two findings', () => {
  const [good] = saved()
  assert.deepEqual(short(follow([good])), ['aiur · repeated-setup · runner-owner · verified'])
  for (const Revision of ['unknown', '', '0', '1.5', 'NaN']) for (const rows of [[{ ...good, Revision }], [good, { ...good, Revision }]])
    assert.deepEqual(short(follow(rows)), ['aiur · repeated-setup · runner-owner · open'], Revision)
  const left = { ...good, Project: 'a b', Finding: 'c' }, right = { ...good, Project: 'a', Finding: 'b c', Problem: 'still there' }
  const expected = ['a b · c · runner-owner · verified', 'a · b c · runner-owner · failed'].sort()
  assert.deepEqual(short(follow([left, right])), expected)
  assert.deepEqual(short(model([left, right])), expected)
  // An older window of one finding does not hide behind the other one.
  assert.equal(inWindow([left, { ...right, Window: 'W1' }]).length, 2)
})

test('a correction to zero uses opens the check again under the same owner without a second Request', () => {
  const rows = [...saved(), ...corrected()]
  const aiur = 'aiur · repeated-setup · runner-owner · open'
  assert.equal(short(follow(rows))[0], aiur)
  const asked = new Set(['["aiur","repeated-setup"]', '["atlas","late-review"]', '["atlas","repeated-setup"]'])
  assert.equal(short(model(rows, asked))[0], aiur)
  assert.ok(model(rows, asked).every(({ ask }) => !ask))
  // The other project did not change.
  assert.deepEqual(short(follow(rows)).slice(1), short(follow(saved())).slice(1))
})

type Report = { values: Row, verdict: string }
/** A simulated reader with a saved report. undefined means that the source does not open. */
function reopen(last: Report, now: Row | undefined, text = guide) {
  const listed = /^Saved values: (.+)\.$/m.exec(text)?.[1].split(', ').map(name => name.replaceAll('`', '')) ?? assert.fail('No saved values')
  const cases: Record<string, boolean> = { 'The source does not open': !now,
    'A saved value is different': !!now && listed.some(name => now[name] !== last.values[name]), 'Anything else': true }
  const rule = table('Reuse the last report', text).find(row => known(cases, row.Now)) ?? assert.fail('No rule fits')
  return rule.Do === 'return' ? last.verdict : 'compare'
}

test('an old verified report counts only while its source opens and every saved value is the same', () => {
  const values: Row = { project: 'aiur', finding: 'repeated-setup', owner: 'runner-owner', window: 'W2', revision: '1', fingerprint: 'f1', 'guide version': 'aiur-meta-improve@1' }
  const last = { values, verdict: 'verified' }
  assert.equal(reopen(last, { ...values }), 'verified')
  for (const name of Object.keys(values)) assert.equal(reopen(last, { ...values, [name]: 'other' }), 'compare', name)
  assert.equal(reopen(last, undefined), 'compare')
  // The new check then finds no evidence, so the old verdict is gone.
  const lost = saved().filter(row => row.Project === 'aiur').map(row => ({ ...row, 'Used the fix': 'unknown', Problem: 'none' }))
  assert.deepEqual(short(follow(lost)), ['aiur · repeated-setup · runner-owner · open'])

  // Negative control: the guide of the first review returned an old "verified" in both cases.
  const change = (from: string, to: string) => { assert.ok(guide.includes(from), from); return guide.replace(from, to) }
  assert.equal(reopen(last, { ...values, 'guide version': 'aiur-meta-improve@2' }, change(', `guide version`.', '.')), 'verified')
  assert.equal(reopen(last, undefined, change('| The source does not open | `compare` |\n', '')), 'verified')
})

test('the tables of the guide agree with the reference model for every list of up to three copies', () => {
  const kinds = ['1', '2'].flatMap(Revision => ['unknown', '0', '2'].flatMap(uses => ['gone', 'still there', 'none'].flatMap(Problem =>
    ['ann', 'bo'].map(Owner => ({ Project: 'p', Finding: 'f', Owner, Window: 'W2', Revision, 'Used the fix': uses, Problem })))))
  const seen: Record<string, number> = {}
  let lists: Row[][] = [[]], checked = 0
  for (let size = 1; size <= 3; size++) {
    lists = lists.flatMap(list => kinds.map(row => [...list, row]))
    for (const list of lists) {
      const mine = short(follow(list)), reference = short(model(list))
      if (mine[0] !== reference[0] || mine.length !== 1) assert.deepEqual(mine, reference, JSON.stringify(list))
      const verdict = mine[0].split(' · ')[3]
      seen[verdict] = (seen[verdict] ?? 0) + 1
      checked++
    }
  }
  assert.equal(checked, 36 + 36 ** 2 + 36 ** 3)
  assert.deepEqual(Object.keys(seen).sort(), ['failed', 'open', 'verified'])
})

test('negative control: a guide with a weaker rule gives a wrong verdict', () => {
  const change = (from: string, to: string) => { assert.ok(guide.includes(from), from); return guide.replace(from, to) }
  const zero = change('| 0 or unknown | Any | `missing` |', '| 0 or unknown | Any | `gone` |')
  assert.equal(short(follow([...saved(), ...corrected()], zero))[0], 'aiur · repeated-setup · runner-owner · verified')
  const absent = change('| Anything else | `open` |', '| Anything else | `verified` |')
  assert.equal(short(follow(saved(), absent))[1], 'atlas · late-review · atlas-owner · verified')
  assert.throws(() => follow(saved(), change('| All gone |', '| Mostly gone |')), /Unknown phrase/)
})

test('two needless delays and one mirror are two events of one rule', () => {
  const rows = table('Count one cause once')
  assert.equal(rows.length, 3)
  assert.equal(new Set(rows.map(row => row.Event)).size, 2)
  assert.equal(new Set(rows.map(row => row.Rule)).size, 1)
  assert.match(guide.split('## Count one cause once')[1], /\*\*Two events, one finding, one proposal\.\*\*/)
})

test('the workflow example is a pinned preview that starts nothing', () => {
  const steps = JSON.parse(/```json\n([^`]+)```/.exec(guide)![1]) as Step[]
  const version = /Guide version `([^`]+)`/.exec(guide)![1], available = new Set(['checkpoint-reader'])
  assert.ok(steps.every(step => step.instructions.startsWith(version) && step.retries === 0))
  const preview = advance({ steps, available })
  assert.ok(preview.error === undefined, JSON.stringify(preview))
  assert.deepEqual([preview.ready, preview.waiting, preview.held], [['read'], [{ step: 'compare', needs: ['read'] }], []])
  const read = { step: 'read', by: 'checkpoint-reader', definition: preview.definition }
  const next = advance({ steps, available, receipts: [read] })
  assert.ok(next.error === undefined)
  assert.deepEqual(next.ready, ['compare'])
  // A result under an older guide does not count for a new one.
  const newer = steps.map(step => ({ ...step, instructions: step.instructions.replace(version, 'aiur-meta-improve@2') }))
  assert.deepEqual(advance({ steps: newer, available, receipts: [read] }), { error: 'stale', at: ['read'] })
})
