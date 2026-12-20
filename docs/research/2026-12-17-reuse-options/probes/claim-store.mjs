// Disposable concurrency counterexamples for V1-03-C. No connection to an Aiur deployment.
import assert from 'node:assert/strict'
import {createRequire} from 'node:module'
import {appendFileSync} from 'node:fs'
import {resolve,join} from 'node:path'
import {setTimeout as pause} from 'node:timers/promises'
import {connection,isolated} from './graph-fixture.mjs'

const root = resolve(process.argv[2])
if (process.argv[3] !== 'worker') {
  await isolated(root,import.meta.filename,async ({worker,events})=>{
    worker('durable','claim','compare')
    for (const line of events('claim')) console.log(line)
  })
} else {
  const {Client} = createRequire(join(root,'durable','package.json'))('pg')
  const connect = async () => {
    const c = new Client({connectionString:connection()})
    await c.connect()
    const {rows} = await c.query("select inet_server_addr() is null as local, current_setting('listen_addresses') as bind")
    assert.deepEqual(rows,[{local:true,bind:''}])
    await c.query('set default_transaction_isolation to \'read committed\'')
    await c.query("set statement_timeout='10s'")
    return c
  }
  const a = await connect(), b = await connect()
  const log = line => appendFileSync('claim.log',line+'\n')
  // Receipt and simulated effect are committed in the very same statement.
  // The cases differ only in how the current generation is checked.
  const conditions = {
    earlier: 'true',
    snapshot: 'exists (select from authority where id=1 and generation=$1)',
    locked: 'exists (select from authority where id=1 and generation=$1 for update)',
    colocated: 'generation=$1'
  }
  function publish(c,mode,generation) {
    return c.query(`with accepted as (
      update destination set visible=$1 where id=1 and ${conditions[mode]} returning visible
    ) insert into receipts select visible from accepted returning writer`,[generation])
  }

  async function commitAfterOverlap() {
    const start = performance.now()
    try {
      while (true) {
        const {rows} = await b.query('select pg_backend_pid()=any(pg_blocking_pids($1)) as blocked',[a.processID])
        if (rows[0].blocked) break
        assert(performance.now()-start<5000,'A never waited for B')
        await pause(15)
      }
      await b.query('commit')
    } catch (error) {
      await b.query('rollback')
      throw error
    }
  }

  async function trial(mode) {
    await b.query('truncate authority,destination,receipts')
    await b.query('insert into authority values(1,4)')
    await b.query('insert into destination values(1,4,0)')
    // Old A observed a valid grant. The caller can disappear until after the transfer.
    assert.equal((await a.query('select generation from authority where id=1')).rows[0].generation,4)

    await b.query('begin')
    await b.query('update authority set generation=5 where id=1')
    await b.query('update destination set generation=5 where id=1')
    assert.equal((await publish(b,mode,5)).rowCount,1)
    // B has written but has yet to commit. A's statement starts with generation 4 visible.
    const [attempted] = await Promise.all([publish(a,mode,4), commitAfterOverlap()])
    const wrote = attempted.rowCount
    const {rows:[result]} = await a.query(`select visible, generation,
      (select array_agg(writer order by writer) from receipts) as writers from destination where id=1`)
    const unsafe = mode==='earlier' || mode==='snapshot'
    assert.equal(wrote,Number(unsafe))
    assert.deepEqual(result,{visible:unsafe?4:5, generation:5, writers:unsafe?[4,5]:[5]})
    return mode+' stale writes='+wrote+' visible='+result.visible+' receipts='+result.writers.join(',')
  }
  try {
    const {rows:[version]} = await a.query('show server_version')
    log('Postgres '+version.server_version+' · read committed')
    await a.query('create table authority(id integer primary key,generation integer)')
    await a.query('create table destination(id integer primary key,generation integer,visible integer)')
    await a.query('create table receipts(writer integer primary key)')
    for (const mode of Object.keys(conditions)) {
      const traces = []
      for (let i=0;i<10;i++) traces.push(await trial(mode))
      assert.equal(new Set(traces).size,1)
      log('10/10 '+traces[0])
    }
  } finally { await Promise.all([a.end(),b.end()]) }
}
