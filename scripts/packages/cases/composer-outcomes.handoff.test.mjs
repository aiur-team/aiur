// One message of a creator, from the composer into Intake. Each step is a new process, so only the SQLite file connects them.
// Both installed packages are real. The chat owner, the split and the access are fixtures, and no ticket is made.
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import test from 'node:test'
import { fileURLToPath } from 'node:url'
import { deserialize, serialize } from 'node:v8'
import { bindComposer } from '@aiur/conversation-widget/bind'
import { readOutcomes, recordOutcomes } from '@aiur/group-intake/outcomes'

const scope = { account: 'kim', project: 'game', thread: 'ideas' }
const quotes = ['Make the door red.', 'Let me download my level.', 'Tell me when a level breaks.'], question = 'Is the game free?'
const words = [...quotes, question].join(' '), newer = 'And a blue roof.'
const outcome = (quote, i) => ({ part: 'request-' + i, kind: 'outcome', quote, summary: 'Result ' + i, check: 'Check ' + i, steps: [{ workKey: 'work-' + i, needs: ['need ' + i] }] })
const asked = { part: 'question', kind: 'question', quote: question }
// How a person read the message. The second reading takes two requests as one.
const splits = { three: [...quotes.map(outcome), asked], two: [outcome(quotes.slice(0, 2).join(' '), 0), outcome(quotes[2], 2), asked] }

const [, , file, command, ...args] = process.argv
function open(path) {
  const db = new DatabaseSync(path, { timeout: 5000 })
  db.exec(`CREATE TABLE IF NOT EXISTS settings (name TEXT PRIMARY KEY, value TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS drafts (id TEXT PRIMARY KEY, saved TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS messages (id INTEGER PRIMARY KEY, scope TEXT NOT NULL, draft TEXT NOT NULL, version INTEGER NOT NULL, text TEXT NOT NULL, UNIQUE (scope, draft, version));
    CREATE TABLE IF NOT EXISTS deliveries (message INTEGER PRIMARY KEY, done INTEGER NOT NULL);
    CREATE TABLE IF NOT EXISTS refusals (key TEXT PRIMARY KEY);
    CREATE TABLE IF NOT EXISTS ledger (project TEXT PRIMARY KEY, last INTEGER NOT NULL, saved BLOB NOT NULL)`)
  return db
}
const stop = () => process.kill(process.pid, 'SIGKILL')

/** Everything here reads the file again. Access is read in the same transaction as the records that it protects. */
function host(db) {
  const setting = name => db.prepare('SELECT value FROM settings WHERE name=?').get(name)?.value
  function transact(decide) {
    db.exec('BEGIN IMMEDIATE')
    try { const result = decide(); db.exec('COMMIT'); return result }
    catch (error) { db.exec('ROLLBACK'); throw error }
  }
  const find = ({ scope, draftId, version }) => db.prepare('SELECT id FROM messages WHERE scope=? AND draft=? AND version=?').get(JSON.stringify(scope), draftId, version)
  const keyOf = ({ scope, draftId, version }) => JSON.stringify({ scope, draftId, version })
  const accepted = ({ draftId, version }, { id }) => ({ status: 'accepted', draftId, version, messageId: 'm' + id })
  return {
    transact,
    drafts: {
      get(id) { const row = db.prepare('SELECT saved FROM drafts WHERE id=?').get(id); return row && JSON.parse(row.saved) },
      set(id, draft) { db.prepare('INSERT INTO drafts VALUES (?, ?) ON CONFLICT (id) DO UPDATE SET saved=excluded.saved').run(id, JSON.stringify(draft)) },
    },
    /** Publish once for each key. The open delivery is saved together with the message. */
    accept: (message, remember) => transact(() => {
      if (setting('access') !== 'publish') return { status: 'denied' }
      if (db.prepare('SELECT 1 FROM refusals WHERE key=?').get(keyOf(message))) return { status: 'refused' }
      if (!find(message)) {
        const { lastInsertRowid: id } = db.prepare('INSERT INTO messages (scope, draft, version, text) VALUES (?, ?, ?, ?)').run(JSON.stringify(message.scope), message.draftId, message.version, message.text)
        // Only the control host commits here.
        if (setting('commits') === 'twice') db.exec('COMMIT; BEGIN IMMEDIATE')
        if (remember) db.prepare('INSERT INTO deliveries VALUES (?, 0)').run(id)
      }
      return accepted(message, find(message))
    }),
    /** A missing message can still be on its way, so it is uncertain. A host that settles saves a refusal for its key first. No late request can publish it after that. */
    lookup: key => transact(() => {
      if (setting('access') !== 'publish') return { status: 'denied' }
      const found = setting('chat') !== 'down' && find(key)
      if (found) return accepted(key, found)
      if (setting('chat') !== 'settles') return { status: 'uncertain' }
      db.prepare('INSERT INTO refusals VALUES (?) ON CONFLICT DO NOTHING').run(keyOf(key))
      return { status: 'refused' }
    }),
    outcomes: { transact: (project, decide) => transact(() => {
      const row = db.prepare('SELECT last, saved FROM ledger WHERE project=?').get(project)
      const ledger = row ? deserialize(row.saved) : { messages: new Map(), outcomes: new Map() }
      let last = row?.last ?? 0
      const result = decide(ledger, { ms: 20, access: setting('access'), wording: true, release: false, next: () => String(++last) })
      db.prepare('INSERT INTO ledger VALUES (?, ?, ?) ON CONFLICT (project) DO UPDATE SET last=excluded.last, saved=excluded.saved').run(project, last, serialize(ledger))
      return result
    }) },
  }
}

/** An input as the page has it. type stands for the person. */
function keyboard() {
  const input = Object.assign(new EventTarget(), { value: '' })
  return { input, type(value) { input.value = value; input.dispatchEvent(new Event('input')) } }
}

const commands = {
  /** The chat owner publishes the words, and the page is gone before the reply. */
  async send({ drafts, accept }, remember = 'remember') {
    if (remember === 'half') {
      // The process ends right before the delivery is written, wherever the host does that.
      db.function('stop', stop)
      db.exec('CREATE TEMP TRIGGER half BEFORE INSERT ON deliveries BEGIN SELECT stop(); END')
    }
    const { input, type } = keyboard()
    const composer = bindComposer({ input, scope, drafts, async onSend(message) {
      // The request arrives twice, and both replies are lost.
      for (const _ of [1, 2]) accept(message, remember !== 'forget')
      stop()
    } })
    type(words)
    await composer.send()
  },
  /** The page is opened again, and the person presses Send. The newer words come before that, while the chat owner looks, or while it publishes. */
  async reopen({ drafts, accept, lookup }, when) {
    const { input, type } = keyboard()
    let sends = 0
    const composer = bindComposer({ input, scope, drafts, async onSend(message) {
      sends++
      if (when === 'publishing') type(newer)
      return accept(message, true)
    }, async lookup(key) {
      if (when === 'during') type(newer)
      return lookup(key)
    } })
    const { unsettled: key } = composer.state
    if (when === 'before') type(newer)
    const { status } = await composer.send(), { text, unsettled } = composer.state
    assert.equal(input.value, text)
    return { key, status, sends, text, unsettled }
  },
  /** The first request arrives after its key was refused. */
  late: ({ accept }) => db.prepare('SELECT key FROM refusals').all().map(({ key }) => accept({ ...JSON.parse(key), text: words }, true)),
  /** Give each open delivery to Intake. It stays open until Intake confirms that it has the message. */
  deliver({ transact, outcomes }, split, mode) {
    const rows = transact(() => db.prepare('SELECT id, scope, text FROM messages JOIN deliveries ON message=id WHERE done=0 OR ?').all(Number(mode === 'again')))
    return rows.map(({ id, scope, text }) => {
      const { project, account } = JSON.parse(scope)
      const answer = recordOutcomes({ project, source: 'chat/m' + id, revision: 1, by: account, atMs: 10, text, pieces: text === newer ? [outcome(newer, 3)] : splits[split] }, outcomes)
      if (mode === 'stop') stop()
      if (['saved', 'already saved', 'no work'].includes(answer.kind)) db.prepare('UPDATE deliveries SET done=1 WHERE message=?').run(id)
      return { kind: answer.kind, refs: answer.outcomes?.map(({ ref }) => ref), other: answer.other }
    })
  },
  /** The results of each sent draft, only if its message is confirmed, Intake has it and this reader has access now. */
  show({ lookup, outcomes }, thread = scope.thread, ends) {
    return db.prepare('SELECT draft, version FROM messages ORDER BY id').all().map(({ draft, version }) => {
      const reply = lookup({ scope: { ...scope, thread }, draftId: draft, version })
      if (reply.status !== 'accepted') return { withheld: reply.status }
      if (db.prepare('SELECT done FROM deliveries WHERE message=?').get(Number(reply.messageId.slice(1)))?.done !== 1) return { withheld: 'not delivered' }
      // Access can end between the two owners, so Intake checks it again.
      if (ends) db.exec("UPDATE settings SET value='denied' WHERE name='access'")
      const answer = readOutcomes(scope.project, outcomes, 'chat/' + reply.messageId)
      return answer.kind === 'outcomes' ? { shown: answer.outcomes.map(({ ref, original: [{ by, quote }] }) => [ref, by, quote]) } : { withheld: answer.kind }
    })
  },
}

const db = command && open(file)
if (command) console.log(JSON.stringify(await commands[command](host(db), ...args)))
else {
test('BO-60 and Intake · a creator message keeps its three outcomes after either reply is lost', t => {
  const root = mkdtempSync(join(tmpdir(), 'composer-outcomes-'))
  t.after(() => rmSync(root, { recursive: true, force: true }))
  function start(name) {
    const path = join(root, name + '.sqlite')
    function invoke(...args) {
      return spawnSync(process.execPath, [fileURLToPath(import.meta.url), path, ...args], { env: {}, encoding: 'utf8', timeout: 10_000 })
    }
    function read(look) { const db = open(path); try { return look(db) } finally { db.close() } }
    const set = (name, value) => read(db => db.prepare('INSERT INTO settings VALUES (?, ?) ON CONFLICT (name) DO UPDATE SET value=excluded.value').run(name, value))
    set('access', 'publish')
    set('chat', 'up')
    return {
      set,
      run(...args) { const child = invoke(...args); assert.equal(child.status, 0, child.signal + ' ' + child.stderr); return JSON.parse(child.stdout) },
      lose(...args) { const child = invoke(...args); assert.equal(child.signal, 'SIGKILL', child.stdout + child.stderr) },
      saved: () => read(db => ({
        messages: db.prepare('SELECT scope, text FROM messages').all().map(({ scope, text }) => [JSON.parse(scope), text]),
        draft: JSON.parse(db.prepare('SELECT saved FROM drafts').get().saved).text,
        due: db.prepare('SELECT count(*) AS n FROM deliveries WHERE done=0').get().n,
        outcomes: db.prepare('SELECT saved FROM ledger').all().flatMap(({ saved }) => [...deserialize(saved).outcomes.keys()]),
      })),
    }
  }
  const one = [[scope, words]], refs = ['O1', 'O2', 'O3'], other = [{ part: 'question', kind: 'question' }]
  const { run, lose, saved, set } = start('kept')

  // First loss. The message is published, and its page never hears about it.
  lose('send')
  assert.deepEqual(saved(), { messages: one, draft: words, due: 1, outcomes: [] })
  // While the chat owner cannot answer, nothing is sent again and nothing is shown.
  set('chat', 'down')
  const unclear = run('reopen'), { key } = unclear, show = (...args) => run('show', ...args)
  assert.deepEqual(unclear, { key, status: 'unknown', sends: 0, text: words, unsettled: key })
  assert.deepEqual(show(), [{ withheld: 'uncertain' }])
  set('chat', 'up')
  // The lookup confirms the sent words. What the person types meanwhile stays in the input, unsent, also after another restart.
  const kept = { status: 'accepted', sends: 0, text: newer, unsettled: null }
  assert.deepEqual(run('reopen', 'during'), { key, ...kept })
  assert.deepEqual(saved(), { messages: one, draft: newer, due: 1, outcomes: [] })
  assert.deepEqual(show(), [{ withheld: 'not delivered' }])

  // Access that ended leaves the delivery open. Then the second loss: Intake has saved the split, and its caller never records that.
  set('access', 'denied')
  assert.deepEqual(run('deliver', 'three'), [{ kind: 'denied' }])
  assert.deepEqual(saved(), { messages: one, draft: newer, due: 1, outcomes: [] })
  set('access', 'publish')
  lose('deliver', 'three', 'stop')
  assert.deepEqual(saved(), { messages: one, draft: newer, due: 1, outcomes: refs })
  assert.deepEqual(show(), [{ withheld: 'not delivered' }])
  // Another reading of the same revision is refused and settles nothing. The same one is recognized, now and on every repeat.
  assert.deepEqual(run('deliver', 'two'), [{ kind: 'different split', refs, other }])
  assert.deepEqual(saved(), { messages: one, draft: newer, due: 1, outcomes: refs })
  assert.deepEqual(run('deliver', 'three'), [{ kind: 'already saved', refs, other }])
  assert.deepEqual(run('deliver', 'three'), [])
  assert.deepEqual(run('deliver', 'three', 'again'), [{ kind: 'already saved', refs, other }])
  assert.deepEqual(saved(), { messages: one, draft: newer, due: 0, outcomes: refs })

  // Three results in the words of the creator, and none for the question. Only for this thread, with access and a confirmed message.
  const shown = [{ shown: refs.map((ref, i) => [ref, scope.account, quotes[i]]) }]
  assert.deepEqual(show(), shown)
  assert.deepEqual(show('music'), [{ withheld: 'uncertain' }])
  for (const [name, value, usual, why] of [['access', 'denied', 'publish', 'denied'], ['access', 'unknown', 'publish', 'denied'], ['chat', 'down', 'up', 'uncertain']]) {
    set(name, value)
    assert.deepEqual(show(), [{ withheld: why }], name + ' ' + value)
    set(name, usual)
  }
  assert.deepEqual(show(scope.thread, 'ends'), [{ withheld: 'denied' }])
  set('access', 'publish')
  assert.deepEqual(show(), shown)

  // Compare. With the newer words already in the input, Send is a new request to publish them, so there are two messages.
  const both = start('both')
  both.lose('send')
  const { status, sends } = both.run('reopen', 'before')
  assert.deepEqual([status, sends], ['accepted', 1])
  assert.deepEqual(both.saved().messages, [...one, [scope, newer]])
  // The first words again, from a new draft, are a third message. Each message shows only its own results.
  both.lose('send')
  assert.deepEqual(both.saved().messages, [...one, [scope, newer], ...one])
  assert.deepEqual(both.run('deliver', 'three').map(({ kind, refs }) => [kind, refs]), [['saved', refs], ['saved', ['O4']], ['saved', ['O5', 'O6', 'O7']]])
  assert.deepEqual(both.run('show'), [...shown, { shown: [['O4', scope.account, newer]] }, { shown: ['O5', 'O6', 'O7'].map((ref, i) => [ref, scope.account, quotes[i]]) }])

  // The host stops after the message and before its delivery, so neither is there. A host that refuses the message saves nothing either.
  const half = start('half'), refused = start('refused'), nothing = { messages: [], draft: words, due: 0, outcomes: [] }
  half.lose('send', 'half')
  assert.deepEqual(half.saved(), nothing)
  refused.set('access', 'denied')
  refused.lose('send')
  assert.deepEqual(refused.saved(), nothing)
  // While the first request can still arrive, Send repeats nothing.
  const { key: first, ...waits } = half.run('reopen')
  assert.deepEqual(waits, { status: 'unknown', sends: 0, text: words, unsettled: first })
  // Once the host refuses that key for good, one Send publishes the same words under a new version. What the person types meanwhile stays.
  function recovers(world) {
    world.set('chat', 'settles')
    world.run('reopen', 'publishing')
    world.run('deliver', 'three')
    assert.deepEqual(world.saved(), { messages: one, draft: newer, due: 0, outcomes: refs })
  }
  recovers(half)
  assert.deepEqual(half.run('show'), shown)
  assert.deepEqual(half.run('late'), [{ status: 'refused' }])
  assert.deepEqual(half.saved().messages, one)

  // Control. This host commits the message and then its delivery. After the same stop the message is there, and nobody gives it to Intake.
  const split = start('split')
  split.set('commits', 'twice')
  split.lose('send', 'half')
  assert.deepEqual(split.saved(), { ...nothing, messages: one })
  assert.throws(() => recovers(split), ({ actual }) => {
    assert.deepEqual(actual, { messages: one, draft: '', due: 0, outcomes: [] })
    return true
  })

  // Control. Only the message is saved. The page looks the same, and after the restart nobody knows that Intake needs it.
  const control = start('control')
  control.lose('send', 'forget')
  const { key: lost, ...page } = control.run('reopen', 'during')
  assert.ok(lost)
  assert.deepEqual(page, kept)
  assert.deepEqual(control.run('deliver', 'three'), [])
  assert.deepEqual(control.saved(), { messages: one, draft: newer, due: 0, outcomes: [] })
})
}
