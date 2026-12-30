import { randomUUID } from 'node:crypto'
import { parseArgs } from 'node:util'
import { analyzeOrder } from '../../group-build-order/planner/analyzeOrder.ts'
import { activity } from '../../group-delivery/examples/activity.mts'
import { planSkills } from '../../group-skills/manifest.ts'
import { recordOperations, type Permit } from '../../group-telemetry/examples/invocations.mts'
import { validateProposal, type Proposal } from '../src/intake-policy.ts'
import { claimOf, object, related, ticketRef } from './candidates.mts'
import { limits, readIssue, type Reader } from './github.mts'

type Log = ReturnType<typeof recordOperations>
type Observation = Extract<Awaited<ReturnType<typeof readIssue>>, { ticket: unknown }>
const strings = (input: unknown): input is string[] =>
  Array.isArray(input) && input.every(s => typeof s === 'string' && s.trim())

// Preserve the earlier proposal digest, actor and generations. Computing the review
// from today's observations would conceal the very changes Intake checks for.
function comparison(data: unknown, repo: string) {
  const input = object(data), p = object(input?.proposal), review = object(input?.review), lookup = object(review?.lookup)
  if (!input || typeof input.actor !== 'string' || !p || p.project !== repo || !strings(p.needs) ||
      (p.action !== 'create' && p.action !== 'extend' && p.action !== 'split' && p.action !== 'consolidate') ||
      (p.target !== undefined && (typeof p.target !== 'string' || ticketRef(p.target)?.repo !== repo)) ||
      (p.reason !== undefined && typeof p.reason !== 'string') || typeof review?.actor !== 'string' ||
      typeof review.proposalDigest !== 'string' || !Array.isArray(lookup?.candidates) ||
      !Array.isArray(lookup.scope) || lookup.scope.length !== 1 || lookup.scope[0] !== repo) return
  const proposal: Proposal = { project: repo, action: p.action, target: p.target, needs: p.needs, reason: p.reason }
  const candidates = []
  for (const value of lookup.candidates) {
    const row = object(value)
    if (!row || row.project !== repo || typeof row.ref !== 'string' || ticketRef(row.ref)?.repo !== repo ||
        typeof row.revision !== 'string' || !strings(row.overlap)) return
    candidates.push({ project: repo, ref: row.ref, revision: row.revision, claim: claimOf(row.claim), overlap: row.overlap })
  }
  return { actor: input.actor, proposal, review: { actor: review.actor, proposalDigest: review.proposalDigest,
    lookup: { scope: [repo], complete: lookup.complete === true, candidates } } }
}

async function summarize(input: Reader, result: Observation, log: Log) {
  const { repo, ticket, snapshot, native, dependencies } = result, { revision, coverage } = ticket
  const evidence = object(input.evidence), trigger = input.trigger ?? 'agent'
  const call = <T,>(key: string, fn: () => T, held?: (value: T) => boolean) =>
    log.call({ key, via: 'library', trigger }, fn, value => held?.(value) ? 'held' : 'returned')
  const title = String(ticket.values.title), body = String(ticket.values.body ?? '')
  const observed = [...(dependencies ?? []), ...(native.blockers ?? [])]
  const { summary: relatedWork, hits, rows, orderingHint, ordering, suggestions: possible } = await call('intake.related',
    () => related({ ticket: input.ticket, title, body, paths: snapshot?.paths, observed, parent: native.parent },
      evidence?.cache, input.now()))
  const suggestions = result.kind === 'preview' && !result.snapshotReason ? possible : []
  const hints = snapshot?.ownerHints, claim = claimOf(snapshot?.claim)
  const ownerHint = !strings(hints) || !hints.length ? 'unknown' : hints.length === 1 ? 'caller' : 'ambiguous'

  const prerequisites = ticket.prerequisites
  const order = prerequisites && await call('build-order.analyzeOrder', () => analyzeOrder({
    revision, gates: [], tickets: [ticket.ref, ...prerequisites].map(id => ({ id })),
    edges: prerequisites.map(to => ({ from: ticket.ref, to, kind: 'depends_on' })),
  }), plan => !plan.ok || !!plan.holds.length)

  const skill = object(evidence?.skill)
  const plan = skill && typeof skill.text === 'string' && typeof skill.sha256 === 'string'
    ? await call('skills.planSkills', () => planSkills({
      client: 'lead', selected: ['aiur-work-intake'], grants: new Set(['intake']), maxBytes: 65_536,
      manifest: [{ id: 'intake', action: 'aiur-work-intake', path: 'SKILL.md', clients: ['lead'], sha256: String(skill.sha256) }],
      files: new Map([['SKILL.md', Buffer.from(String(skill.text))]]),
    }), result => !!result.error) : undefined

  const reviewed = comparison(evidence?.comparison, repo)
  const callerReportsComplete = result.kind === 'preview' && !!snapshot && coverage.history === 'complete' &&
    coverage.prerequisites === 'complete' && relatedWork.callerComplete && relatedWork.coverage === 'partial' &&
    (snapshot.parent === undefined || !!native.parent) && (snapshot.blockers === undefined || !!native.blockers) &&
    !relatedWork.unlistedLinks && !relatedWork.missingPrPaths && !relatedWork.partialPaths &&
    !Object.values(relatedWork.skipped).some(Boolean)
  const verdict = reviewed && await call('intake.validateProposal', () => validateProposal({
    ...reviewed, fresh: { scope: [repo], complete: callerReportsComplete, candidates: [
      { project: repo, ref: input.ticket, revision, claim },
      ...rows.filter(row => row.kind !== 'pr').map(row => ({
        project: repo, ref: row.ticket, revision: row.revision, claim: row.claim,
      })),
    ] },
  }), result => result.kind !== 'current')

  return {
    local: { ticket: input.ticket, revision, native, ordering, suggestions,
      hits: hits.filter(hit => hit.signals[0] !== 'weak'),
      weak: hits.filter(hit => hit.signals[0] === 'weak').map(hit => hit.ticket) },
    evidence: {
      tracker: {
        source: 'adapter', lifecycle: ticket.lifecycle, revision: result.kind === 'preview' ? 'rechecked' : 'changed',
        coverage, historySource: snapshot?.history ? 'caller' : 'unknown',
        prerequisitesSource: prerequisites ? 'caller' : 'unknown', orderingHint,
        native: { parent: native.parent ? 'caller' : 'unknown', blockers: native.blockers?.length ?? 'unknown' },
      },
      snapshot: snapshot ? 'caller' : result.snapshotReason ? 'stale or mismatched' : 'unknown',
      snapshotReason: result.snapshotReason,
      ownerHint, claim: claim === 'unknown' ? 'unknown' : 'caller', related: relatedWork, suggestedFiles: suggestions.length,
      order: order?.ok ? { outstanding: order.holds.length } : order ? 'invalid' : 'unknown',
      skill: plan ? plan.error ?? 'caller bytes matched' : evidence?.skill ? 'invalid' : 'missing',
      intake: verdict ? { basis: 'caller', action: reviewed?.proposal.action, verdict: verdict.kind }
        : evidence?.comparison ? 'invalid' : 'manual',
    },
  }
}

/** Capture the ticket and caller's JSON evidence once. Share only report. Keep local with the authorized caller. */
export async function inspect(reader: Reader) {
  // A caller may reuse the reader while the request is pending. Access must still be checked live.
  const input = Object.freeze({
    ticket: reader.ticket, mode: reader.mode, trigger: reader.trigger, evidence: structuredClone(reader.evidence),
    permit: () => reader.permit(), now: reader.now.bind(reader), send: reader.send.bind(reader),
  })
  const context = { project: input.ticket, run: randomUUID(), attempt: randomUUID(), mode: input.mode }
  const permit: Permit = c => c.run === context.run && c.attempt === context.attempt &&
    c.project === context.project && c.mode === context.mode
  const log = recordOperations(context, permit)
  const observation = await readIssue(input, log)
  const findings = 'ticket' in observation ? await summarize(input, observation, log) : undefined
  const saved = log.snapshot()
  const trace = saved && activity({
    context, batches: [saved], coverage: 'partial',
    expected: ['github-access.classifyRead', 'github.getIssue', 'tracker.read', 'intake.related',
      'skills.planSkills', 'build-order.analyzeOrder', 'intake.validateProposal'],
  }, permit)
  const revoked = 'ticket' in observation && !observation.current()
  const kind = revoked ? 'denied' : observation.kind, evidence = revoked ? undefined : findings?.evidence
  const next = kind === 'stale' ? 'Repeat the comparison on the new revision.'
    : !evidence ? 'Check the read permit and retry with current evidence.'
    : evidence.snapshotReason === 'revision differs' ? 'Refresh the snapshot using the exact ETag from the same issue reader.'
    : evidence.tracker.orderingHint ? 'Check the ordering mentioned in the ticket with its owner.'
    : evidence.snapshot === 'stale or mismatched' || evidence.related.coverage === 'stale' ||
      (typeof evidence.intake === 'object' && evidence.intake.verdict === 'stale') ? 'Refresh the evidence and compare outcomes again.'
    : evidence.ownerHint === 'ambiguous' || evidence.claim === 'unknown' ? 'Confirm current ownership and claims before coordinating work.'
    : typeof evidence.order === 'object' && evidence.order.outstanding ? 'Check evidence for the outstanding prerequisites.'
    : 'Compare acceptance checks with the owner and verify the missing evidence.'
  return {
    report: {
      kind, scope: 'one GitHub issue', mode: input.mode, dispatch: 'never', limits, evidence,
      reason: 'reason' in observation ? observation.reason : undefined, next, trace,
    },
    local: revoked ? undefined : findings?.local,
  }
}

function example(): Reader {
  const repo = 'example/editor', ticket = repo + '#7', revision = 'W/"r7"', observedAtMs = 1_800_000_000_000
  const claim = { holder: 'planner', generation: '1' }, other = { holder: 'builder', generation: '3' }
  const candidate = repo + '#9', actor = 'reviewer'
  const issue = {
    number: 7, state: 'open', labels: [], title: 'Restore an autosaved draft', repository_url: 'https://api.github.com/repos/' + repo,
    body: 'Compare #9. Reopen after a crash. Check src/draft.ts.',
  }
  return {
    ticket, mode: 'fixture', trigger: 'human', now: () => observedAtMs,
    permit: () => ({ repo, generation: 'saved' }),
    async send(_, init) {
      const headers = { etag: revision }
      return new Headers(init.headers).has('if-none-match') ? new Response(null, { status: 304, headers }) : Response.json(issue, { headers })
    },
    evidence: {
      snapshot: {
        ticket, revision, observedAtMs, ownerHints: ['planner'], claim, history: { complete: true, items: [] },
        prerequisites: { generation: 'created', items: [repo + '#1'], coverage: 'complete' },
      },
      cache: { observedAtMs, complete: true, rows: [
        { ticket: candidate, title: 'Keep edits safe', kind: 'open', revision: '4', claim: other },
        { ticket: repo + '#12', title: 'Export a portable copy', kind: 'pr', paths: ['src/draft.ts'] },
      ] },
      comparison: {
        actor, proposal: { project: repo, action: 'extend', target: candidate, needs: ['autosave', 'restore'] },
        review: { actor, proposalDigest: '797b6e873dc23ad5751135188630685139faf740b45aa0fd0cae49728712f417',
          lookup: { scope: [repo], complete: true, candidates: [
            { project: repo, ref: ticket, revision, claim, overlap: [] },
            { project: repo, ref: candidate, revision: '4', claim: other, overlap: ['autosave'] },
          ] } },
      },
      skill: { text: 'Compare each acceptance check.', sha256: '66fc9fad0773e0ac0de19cbe6562c91061eb84aaf9e697c0848f06a81f85f495' },
    },
  }
}

/** @internal Format a preview for the terminal. Keep local detail private. */
export function describe({ report, local }: Awaited<ReturnType<typeof inspect>>, showLocal: boolean) {
  const { mode, kind, scope, evidence, trace, next, reason } = report
  const lines = [[mode, scope, kind, reason].filter(Boolean).join(' · ')]
  if (evidence) {
    const { tracker, ownerHint, claim, related, intake, order, skill } = evidence
    const supplied = (value: string) => value === 'caller' ? 'from caller' : value
    const status = (source: string, coverage: string) => source === 'caller' ? coverage + ' (caller)' : coverage
    const signals = Object.entries({ ...related.signals, weak: related.weakOnly }).filter(([, n]) => n).map(([name, n]) => n + ' ' + name)
    const count = evidence.suggestedFiles
    const empty = evidence.snapshotReason ? 'Overlap check incomplete' : count ? '' : 'No match in selected evidence'
    if (evidence.snapshotReason) lines.push('Snapshot skipped · ' + evidence.snapshotReason)
    lines.push(
      [tracker.lifecycle, 'revision ' + tracker.revision, 'labels ' + tracker.coverage.labels,
        'history ' + status(tracker.historySource, tracker.coverage.history),
        'prerequisites ' + status(tracker.prerequisitesSource, tracker.coverage.prerequisites),
        typeof order === 'object' && order.outstanding + ' outstanding'].filter(Boolean).join(' · '),
      'Native links · parent ' + supplied(tracker.native.parent) + ' · blockers ' + tracker.native.blockers,
      ['Owner hint ' + supplied(ownerHint), 'claim ' + supplied(claim), 'skill ' + skill,
        typeof intake === 'string' ? 'comparison ' + intake : 'Caller review (' + intake.action + ') ' + intake.verdict].join(' · '),
      [related.matches ? 'Possible overlaps (' + signals.join(', ') + ')' : empty,
        count && count + (count === 1 ? ' file' : ' files') + ' to check',
        related.examined + ' cached rows', 'coverage ' + related.coverage, related.missingPrPaths && related.missingPrPaths + ' PRs missing paths',
        related.partialPaths && 'incomplete paths', related.omitted && related.omitted + ' more hits'].filter(Boolean).join(' · '),
    )
    if (showLocal && local) {
      lines.push(local.ticket + ' ' + local.revision)
      if (local.native.parent) lines.push('Parent · ' + local.native.parent)
      if (local.native.blockers?.length) lines.push('Blockers · ' + local.native.blockers.join(', '))
      if (local.ordering.length) lines.push('Check ordering · ' + local.ordering.join(', '))
      for (const { ticket, signals, path } of local.hits)
        lines.push(ticket + ' · ' + signals.join(', ') + (path ? ` · ${path.file} (${path.from} and ${path.against})` : ''))
      for (const { file, reason, pulls, merges } of local.suggestions)
        lines.push(`Check ${file} (${reason}) · open ${pulls.join(', ')}` + (merges ? ' · merged ' + merges.join(', ') : ''))
    }
  }
  const reads = trace?.steps.filter(s => s.key === 'github.getIssue').length
  lines.push([trace?.counts?.called ?? 'Unknown', 'observed calls ·', reads ?? 'unknown',
    mode === 'fixture' ? 'saved replies' : 'GitHub GETs', '· no dispatch'].join(' '), next)
  return lines.join('\n')
}

async function readEvidence() {
  const chunks: Buffer[] = []
  let bytes = 0
  for await (const chunk of process.stdin) {
    bytes += chunk.length
    if (bytes > limits.evidenceBytes) throw Error()
    chunks.push(chunk)
  }
  const value = object(JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(Buffer.concat(chunks))))
  if (!value) throw Error()
  return value
}

if (import.meta.main) {
  try {
    const { values, tokens } = parseArgs({ tokens: true, options: {
      live: { type: 'string' }, permit: { type: 'string' }, json: { type: 'boolean' },
      local: { type: 'boolean' }, evidence: { type: 'boolean' }, agent: { type: 'boolean' },
    } })
    if (tokens.length !== Object.keys(values).length || (values.live === undefined) !== (values.permit === undefined) ||
        (values.live !== undefined && !ticketRef(values.live))) throw Error()
    const reader: Reader = values.live === undefined ? example() : {
      ticket: values.live, mode: 'live', trigger: 'human', now: Date.now,
      permit: () => ({ repo: values.permit!, generation: 'one-public-read' }), send: fetch,
    }
    if (values.agent) reader.trigger = 'agent'
    if (values.evidence) reader.evidence = await readEvidence()
    const result = await inspect(reader)
    console.log(values.json ? JSON.stringify(values.local ? result : result.report) : describe(result, !!values.local))
    if (result.report.kind !== 'preview') process.exitCode = 2
  } catch {
    console.error('Invalid input. Use [--live owner/repo#number --permit owner/repo] [--evidence] [--json] [--local] [--agent].')
    process.exitCode = 1
  }
}
