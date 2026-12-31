import {readFileSync,writeFileSync} from 'node:fs'
import assert from 'node:assert/strict'
let s=readFileSync('publish-local.mjs','utf8')
function change(a,b){
  assert(s.includes(a),a)
  s=s.replace(a,b)
}
// Use the same SQLite record as reviewPass. The publisher stores its report, posting information,
// grants and receipts. It never saves a second ticket, writer grant or current round.
change('const result = run(state)',`assert(!Object.hasOwn(state,'journal'))
    assert(!Object.hasOwn(state,'writerGrant'))
    const view = deserialize(db.prepare("SELECT value FROM journal WHERE id = 'view/42'").get().value)
    state.journal = view.ticket
    state.writerGrant = view.writer
    const current = view.review?.approved?.target
    state.round = current && {
      route: {...route,ref:view.ticket.ref,generation:view.ticket.generation,repoId:view.ticket.repoId,scope:view.ticket.scope},
      pull: current.pull, number: current.round, notification: current.notification
    }
    const result = run(state)
    delete state.journal
    delete state.writerGrant
    delete state.round
    db.prepare("UPDATE journal SET value = ? WHERE id = 'view/42'").run(serialize(view))`)
change('function prepare(file,saved) {',`function prepare(file) {
  const db = new DatabaseSync(file)
  try {
    db.exec('BEGIN IMMEDIATE')
    const saved = deserialize(db.prepare("SELECT value FROM journal WHERE id = 'view/42'").get().value)`)
change('  const db = new DatabaseSync(file)\n  try {\n    db.exec(\'CREATE TABLE desk',`  delete state.journal
  delete state.writerGrant
  delete state.round
  db.exec('CREATE TABLE desk`)
change("db.prepare('INSERT INTO desk VALUES (?)').run(serialize(state))","db.prepare('INSERT INTO desk VALUES (?)').run(serialize(state))\n  db.exec('COMMIT')")
writeFileSync('publish-joined.mjs',s)
