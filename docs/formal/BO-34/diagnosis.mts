import assert from 'node:assert/strict'

export type Fault = 'new fault' | 'target fault' | 'flake' | 'setup fault' | 'lost machine'
export type Job = { id: 'j1' | 'j2', attempt: 1 | 2 | null, state: 'failed' | 'passed' | 'skipped' | 'running', shown: readonly Fault[], complete: boolean }
export type Evidence = {
  access: boolean, run: 'wanted' | 'other repository' | 'other run ID', head: 'A' | 'B', attempt: 1 | 2 | null
  listing: 'complete' | 'partial' | 'unavailable', refusedAttempt: 1 | 2 | null, jobs: readonly Job[]
}
type Cause = Fault | 'unknown' | 'never started'
export type Report = { leads: { job: string | null, cause: Cause, also: Fault[], other: string | null }[], missing: string[], next: string }
export type Weaker = 'one flake explains the run' | 'a target fault explains the run' | 'cut evidence is enough' | 'the asked attempt is proof' | 'an empty list never started' |
  'drop contradictions' | 'any repository' | 'any run ID' | 'any head' | 'an old attempt' | 'use a denied read' | 'any refusal' | 'a partial list is complete' |
  'retry any lost machine' | 'name one fault' | 'an empty list is no failure'

/** What the evidence of one failed run proves, what is missing, and what to read next. */
export function diagnose(e: Evidence, weaker?: Weaker): Report | 'inaccessible' | 'wrong-run' | 'changed-head' | 'wrong-attempt' {
  if (!e.access && weaker !== 'use a denied read') return 'inaccessible'
  if ((e.run === 'other repository' && weaker !== 'any repository') || (e.run === 'other run ID' && weaker !== 'any run ID')) return 'wrong-run'
  if (e.head !== 'A' && weaker !== 'any head') return 'changed-head'
  if (e.attempt === 1 && weaker !== 'an old attempt') return 'wrong-attempt'
  const missing: string[] = [], leads: Report['leads'] = [], trusting = weaker === 'the asked attempt is proof'
  if (e.attempt === null && !trusting) return { leads, missing: ['attempt of the run'], next: 'find the attempt of the run' }
  if (e.listing !== 'complete' && weaker !== 'a partial list is complete') missing.push(e.listing + ' job list')
  const content = (job: Job) => JSON.stringify([job.attempt, job.state, job.complete, [...job.shown].sort()])
  for (const id of [...new Set(e.jobs.map(job => job.id))].sort()) {
    const records = e.jobs.filter(job => job.id === id), job = records[0]
    if (records.some(record => content(record) !== content(job))) { if (weaker !== 'drop contradictions') missing.push(id + ' contradicts itself'); continue }
    if (job.attempt === null && !trusting) missing.push(id + ' has no attempt')
    else if (job.attempt === 1) continue
    else if (job.state === 'running') missing.push(id + ' still runs')
    else if (job.state === 'failed') {
      const known = job.complete || weaker === 'cut evidence is enough'
      if (!job.complete || !job.shown.length) missing.push(id + ' annotations')
      const cause: Cause = job.shown.includes('new fault') ? 'new fault' : !known || !job.shown.length ? 'unknown'
        : (['target fault', 'setup fault', 'lost machine', 'flake'] as const).find(fault => job.shown.includes(fault))!
      // Every other fault that the reader saw stays a separate candidate.
      const also = weaker === 'name one fault' ? [] : [...new Set(job.shown)].filter(fault => fault !== cause).sort()
      leads.push({ job: id, cause, also, other: cause === 'new fault' ? null : 'a new fault with the same symptom' })
    }
  }
  for (const [name, fault] of [['one flake explains the run', 'flake'], ['a target fault explains the run', 'target fault']] as const)
    if (weaker === name && leads.some(lead => lead.cause === fault)) for (const lead of leads) lead.cause = fault
  // Only the jobs of this attempt say something about it. Older ones neither fill the list nor contradict a refusal.
  const own = e.jobs.filter(job => job.attempt !== 1)
  if (e.refusedAttempt === 2 || (e.refusedAttempt && weaker === 'any refusal') || weaker === 'an empty list never started') {
    if (!own.length) leads.push({ job: null, cause: 'never started', also: [], other: null })
    else if (e.refusedAttempt === 2) missing.push('the refusal and the jobs disagree')
  } else if (!own.length && weaker !== 'an empty list is no failure') missing.push('jobs of this attempt')
  const lost = leads.filter(lead => lead.cause === 'lost machine' && (!lead.also.length || weaker === 'retry any lost machine'))
  const retry = lost.length > 0 && (weaker === 'retry any lost machine' || (lost.length === leads.length && !missing.length))
  return { leads, missing, next: retry ? 'suggest a retry' : missing.length ? 'read: ' + missing[0] : leads.length ? 'compare ' + (leads[0].job ?? 'the run') + ' with the target branch' : 'nothing' }
}

// The world knows every real fault. The reader above never sees this field.
export type World = Omit<Evidence, 'jobs'> & { jobs: readonly (Job & { real: readonly Fault[] })[] }

// Written from the promises, against the real faults. It never calls diagnose.
function broken(w: World, r: ReturnType<typeof diagnose>) {
  if (typeof r === 'string') return
  if (r.leads.length && !(w.access && w.run === 'wanted' && w.head === 'A' && w.attempt === 2)) return 'evidence of another run'
  if (w.attempt === null && !r.missing.length) return 'hidden gap'
  if (w.attempt === null) return
  const facts = (job: Job & { real: readonly Fault[] }) => JSON.stringify([job.attempt, job.state, job.real, job.shown])
  const twice = w.jobs.some(a => w.jobs.some(b => a.id === b.id && facts(a) !== facts(b)))
  const open = w.jobs.some(job => job.attempt === null || (job.attempt === 2 && (job.state === 'running' || job.shown.length < job.real.length)))
  const own = w.jobs.filter(job => job.attempt !== 1).length > 0
  // Exactly these six things are gaps. With none of them, every failed job has a known cause.
  const gaps = w.listing !== 'complete' || twice || open || own === (w.refusedAttempt === 2)
  if (gaps !== r.missing.length > 0) return gaps ? 'hidden gap' : 'invented gap'
  if (!gaps && r.leads.some(lead => lead.cause === 'unknown')) return 'known cause not named'
  if (r.leads.some(lead => (lead.other === null) !== ['new fault', 'never started'].includes(lead.cause))) return 'no other explanation'
  const failed = w.jobs.filter(job => job.attempt === 2 && job.state === 'failed')
  for (const job of failed) {
    const lead = r.leads.find(item => item.job === job.id)
    if (!lead && !r.missing.some(text => text.startsWith(job.id))) return 'hidden failure'
    if (lead && job.real.includes('new fault') && !['new fault', 'unknown'].includes(lead.cause)) return 'new fault excused'
    const named = lead && [...lead.cause === 'unknown' ? [] : [lead.cause], ...lead.also].sort()
    if (named && JSON.stringify(named) !== JSON.stringify([...job.shown].sort())) return 'known fault hidden'
    if (lead && lead.cause !== 'unknown' && !job.real.includes(lead.cause as Fault)) return 'invented cause'
  }
  if (r.leads.some(lead => lead.job ? !failed.some(job => job.id === lead.job) : w.refusedAttempt !== 2)) return 'invented failure'
  if (r.leads.length > new Set(r.leads.map(lead => lead.job)).size) return 'two causes for one job'
  if (r.next === 'suggest a retry' && (w.listing !== 'complete' || failed.some(job => job.real.some(fault => fault !== 'lost machine')))) return 'unsupported retry'
}

const parts = <T,>(list: readonly T[]): T[][] => list.reduce<T[][]>((all, item) => [...all, ...all.map(part => [...part, item])], [[]])
const faultSets: Fault[][] = [['new fault'], ['target fault'], ['flake'], ['setup fault'], ['lost machine'], ['new fault', 'target fault'], ['new fault', 'flake'], ['target fault', 'flake'],
  ['lost machine', 'flake']]
/** A failed job with its real faults and the part of them that the reader sees. */
export const failure = (real: Fault[], shown = real, attempt: Job['attempt'] = 2) => ({ attempt, state: 'failed' as const, real, shown, complete: shown.length === real.length })
/** Every kind of job record. */
export const records = [...faultSets.flatMap(real => parts(real).map(shown => failure(real, shown))), failure(['new fault'], ['new fault'], 1), failure(['new fault'], ['new fault'], null),
  ...(['passed', 'skipped', 'running'] as const).map(state => ({ attempt: 2 as const, state, real: [], shown: [], complete: true }))]

/** Every returned identity with every list of up to two job records. */
export function visitAll(weaker?: Weaker) {
  const one = records.map(record => ({ id: 'j1' as const, ...record })), two = records.map(record => ({ id: 'j2' as const, ...record }))
  const lists: World['jobs'][] = [[], ...one.map(job => [job]), ...one.flatMap(a => [...one, ...two].map(b => [a, b]))]
  const outcomes = new Set<string>(), found = new Set<string>()
  let inputs = 0, reports = 0
  for (const access of [true, false]) for (const run of ['wanted', 'other repository', 'other run ID'] as const) for (const head of ['A', 'B'] as const)
    for (const attempt of [1, 2, null] as const)
    for (const listing of ['complete', 'partial', 'unavailable'] as const) for (const refusedAttempt of [1, 2, null] as const) for (const jobs of lists) {
      const world: World = { access, run, head, attempt, listing, refusedAttempt, jobs }, result = diagnose(world, weaker), fault = broken(world, result)
      inputs++
      if (fault) found.add(fault)
      if (typeof result === 'string') { outcomes.add(result); continue }
      reports++
      outcomes.add(result.next.split(' ')[0])
      for (const lead of result.leads) outcomes.add(lead.cause)
      // The order of the pages has no meaning.
      if (!weaker && jobs.length === 2) assert.deepEqual(diagnose({ ...world, jobs: [jobs[1], jobs[0]] }), result)
    }
  return { inputs, reports, outcomes, found: [...found].sort() }
}
