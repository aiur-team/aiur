// One host for request outcomes, as short commands. The records and the tickets are in one local SQLite file.
// The tickets are simulated: nothing goes to GitHub, Linear or a provider. The login is a name in the settings file and proves nobody's identity.
import { readFileSync } from 'node:fs'
import { DatabaseSync } from 'node:sqlite'
import { deserialize, serialize } from 'node:v8'
import { closeIfCurrent } from '../../group-tickets/src/close.ts'
import { intakeTracker, type IntakeState, type IntakeStore } from '../../group-tracker/src/submission.ts'
import { claim, type RepositoryState } from '../../work-claims/src/claim.ts'
import { commitEffect } from '../../work-claims/src/commit.ts'
import { coverOutcome, outcomeRecorded, readOutcomes, readTicketNeeds, recordOutcomes, releaseOutcome, type Ledger, type OutcomeStore } from '../src/outcomes.ts'
import type { Desk } from '../src/submit.ts'

/** The owner of the project writes this file. It is read again at each step, so an ended right counts at once. */
type Settings = { file: string, project: string, logins: Record<string, { access: 'publish' | 'history' | 'denied', wording?: boolean, release?: boolean, grant?: number }> }
const accesses = ['publish', 'history', 'denied'] as const
type Saved = { ledger: Ledger, intake: IntakeState<RepositoryState>, count: number }

/** Open the records of one project for one login. */
export function openHost(settingsFile: string, login: string) {
  const settings = (): Settings => JSON.parse(readFileSync(settingsFile, 'utf8')), { file, project } = settings()
  /**
   * The one place that reads rights. The file is only JSON, so each right needs its exact value, and everything else gives none.
   * Settings for another project or file give no right to the records that are open here.
   */
  function right(asked = project) {
    const now = settings(), here = asked === project && now.project === project && now.file === file && Object.hasOwn(now.logins, login)
    const found = here ? now.logins[login] : undefined, grant = found?.grant
    return {
      access: accesses.find(access => access === found?.access) ?? 'denied', wording: found?.wording === true, release: found?.release === true,
      grant: Number.isSafeInteger(grant) && Number(grant) > 0 ? grant : undefined,
    }
  }
  const database = new DatabaseSync(file, { timeout: 5000 })
  database.exec('CREATE TABLE IF NOT EXISTS project (id TEXT PRIMARY KEY, saved BLOB NOT NULL)')
  /** One lock for the decision and its save. */
  function keep<T>(step: (saved: Saved, next: () => string) => T): T {
    database.exec('BEGIN IMMEDIATE')
    try {
      const row = database.prepare('SELECT saved FROM project WHERE id = ?').get(project)
      const saved: Saved = row ? deserialize(row.saved as Uint8Array) : { ledger: { messages: new Map(), outcomes: new Map() }, count: 0,
        intake: { tickets: new Map(), keys: new Map(), effects: new Map(), notices: new Map(), claims: { leases: new Map(), receipts: new Map() } } }
      const result = step(saved, () => String(++saved.count))
      database.prepare('INSERT INTO project VALUES (?, ?) ON CONFLICT (id) DO UPDATE SET saved = excluded.saved').run(project, serialize(saved))
      database.exec('COMMIT')
      return result
    } catch (error) {
      if (database.isTransaction) database.exec('ROLLBACK')
      throw error
    }
  }
  const store: OutcomeStore = { transact: (asked, decide) => keep(({ ledger }, next) => { const { access, wording, release } = right(asked); return decide(ledger, { ms: Date.now(), access, wording, release, next }) }) }
  // Without a grant this login can read the tickets and change none. This file cannot see attempts, pull requests or Commands, so it says that it does not know. It answers only for its own outcomes.
  const tickets: IntakeStore<RepositoryState> = { transact: (asked, decide) => keep(({ intake, ledger }, next) => { const { access, grant } = right(asked); return decide(intake, { ms: Date.now(), access: grant === undefined && access === 'publish' ? 'history' : access, grant: String(grant ?? ''), next, canReceive: () => null, idle: () => null, recorded: (command, revision) => outcomeRecorded(ledger, command, revision) ?? null }) }) }
  const opened = String(right().grant ?? '')
  /** The claim itself checks the rights of now and the grant that this host was opened with. Without them it can only release its own lease. */
  const leases = (action: 'acquire' | 'release') => ({ transact: (asked: string, decide: Parameters<Parameters<typeof claim>[1]['transact']>[1]) =>
    tickets.transact(asked, ({ claims }, { ms, access, grant }) => action === 'acquire' && (access !== 'publish' || grant !== opened) ? 'lost' : decide(claims, ms)) })
  const tracker = intakeTracker(tickets, { claim: input => claim(input, leases(input.action)), commit: commitEffect, close: closeIfCurrent }, { id: login, grant: opened })
  const desk: Desk = {
    tracker, tell: tracker.tell, tellOnce: tracker.tellOnce,
    grant: (name, asked) => name === login ? right(asked).grant : undefined,
    // Equal needs only. A real host brings a reviewed comparison.
    covers: (needs, ticket) => needs.filter(need => ticket.needs.includes(need)),
    // The grant in the settings is the standing approval to file.
    approve: async () => right().grant !== undefined,
  }
  return { project, login, store, desk, close: () => database.close() }
}

if (import.meta.main) {
  const [, , settingsFile, login, command, ...rest] = process.argv, read = (file: string) => JSON.parse(readFileSync(file, 'utf8'))
  if (!settingsFile || !login || !['record', 'release', 'cover', 'list', 'needs'].includes(command) || rest.length !== { record: 1, release: 1, cover: 2, list: 0, needs: 1 }[command])
    throw new Error('Usage: node outcomes.mts SETTINGS LOGIN record MESSAGE | release TEXT | cover REF VERSION | list | needs TICKET')
  const { project, store, desk, close } = openHost(settingsFile, login)
  /** Both records are in one file, but this command reads them one after the other. A worker checks them again at its claim. */
  async function needs(ref: string) {
    const ticket = (await desk.tracker.search(project)).tickets.find(ticket => ticket.ref === ref)
    return ticket ? readTicketNeeds(project, ticket, store) : { kind: 'missing' as const }
  }
  const answer = command === 'record' ? recordOutcomes({ ...read(rest[0]), project }, store) : command === 'release' ? releaseOutcome({ ...read(rest[0]), project, by: login }, store) :
    command === 'cover' ? await coverOutcome({ project, ref: rest[0], version: Number(rest[1]), actor: login }, store, desk) : command === 'needs' ? await needs(rest[0]).catch(() => ({ kind: 'unavailable' as const })) : readOutcomes(project, store)
  close()
  console.log(JSON.stringify(answer, null, 2))
  // Only these answers let the caller go on.
  if (!['saved', 'already saved', 'no work', 'released', 'covered', 'outcomes', 'needs'].includes(answer.kind)) process.exitCode = 3
}
