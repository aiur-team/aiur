// Local research only. Arrange a duplicate delivery before the first handler acknowledges it.
import assert from 'node:assert/strict'
import {createRequire} from 'node:module'
import {resolve, join} from 'node:path'
import {setTimeout as pause} from 'node:timers/promises'
import {connection, isolated} from './graph-fixture.mjs'

const root = resolve(process.argv[2])
if (process.argv[3] !== 'worker') {
  await isolated(root, import.meta.filename, async ({pair}) => {
    await pair('durable')
    await pair('langdb')
  })
} else {
  const [engine, id] = process.argv.slice(4)
  assert(['A','B'].includes(id))
  const load = createRequire(join(root,engine,'package.json'))
  const {Client,Pool} = load('pg')
  const url = connection()
  const pool = new Pool({connectionString:url})
  const query = (sql, values) => pool.query(sql, values).then(r=>r.rows)
  const a = id === 'A'
  const mark = key => query('insert into barriers values ($1)', [engine+':'+key])
  async function wait(key) {
    const start = performance.now()
    while (!(await query('select 1 from barriers where label=$1', [engine+':'+key])).length) {
      assert(performance.now()-start < 15000, 'barrier timed out '+key)
      await pause(15)
    }
  }
  // The lock scenarios share one test-only lock key, serially. No lock across a human wait.
  let holder
  async function lock() {
    holder = new Client({connectionString:url})
    await holder.connect()
    const {rows} = await holder.query('select pg_try_advisory_lock(711,42) as acquired')
    return rows[0].acquired
  }
  async function disconnect() {
    const [{pid}] = (await holder.query('select pg_backend_pid() as pid')).rows
    await holder.end()
    holder = null
    while ((await query("select 1 from pg_locks where pid=$1 and locktype='advisory'",[pid])).length)
      await pause(15)
  }
  // The SQL row is the entire simulated effect. Receiver commits independently of workflow state.
  async function send(run, value, keyed=false) {
    const key = keyed ? run : run+'-'+id
    const rows = await query('insert into receiver values ($1,$2,$3,$4) on conflict do nothing returning who',
      [key,run,id,value])
    if (!keyed) assert.equal(rows.length,1)
    if (a) {
      assert.equal(rows.length,1)
      if (run.startsWith('lang-drop-')) await disconnect()
      await mark(run+'-committed')
      await wait(run+'-release')
    }
    const [receipt] = await query('select who, payload from receiver where identity=$1',[key])
    assert.equal(receipt.payload,value)
    return receipt.who+'-'+value
  }
  async function effects(run,expected) {
    const rows = await query('select who, payload from receiver where run=$1 order by who',[run])
    const observed = rows.map(r=>r.who+'-'+r.payload)
    console.log(run,'receiver',observed.join(','))
    assert.deepEqual(observed,expected)
  }
  try {
    assert.deepEqual(await query("select inet_server_addr() is null as local, current_setting('listen_addresses') as bind"),
      [{local:true,bind:''}])
    if (a) {
      await query('create table if not exists barriers(label text primary key)')
      await query('create table if not exists receiver(identity text primary key,run text,who text,payload text)')
    } else {
      while (!(await query("select to_regclass('public.barriers') as created"))[0].created) await pause(15)
      await wait('first')
    }
    if (engine==='durable') await fixed()
    else await dynamic()
  } finally {
    if (holder) await holder.end()
    if (!pool.ended) await pool.end()
  }
  async function ready() {
    if (a) { await mark('first'); await wait('second') }
    else await mark('second')
  }
  async function fixed() {
    const {DBOS,Error:errors} = load('@dbos-inc/dbos-sdk')
    DBOS.setConfig({name:'two-process', systemDatabaseUrl:url, systemDatabasePool:pool,
      enableOTLP:false, tracingEnabled:false, logLevel:'error', applicationVersion:'race1', executorID:id})
    const publish = DBOS.registerWorkflow(async function publish(run, target) {
      return DBOS.runStep(()=>send(run,target),{name:'send',retriesAllowed:false})
    })
    await DBOS.launch()
    try {
      assert.equal(DBOS.executorID,id)
      await ready()
      for (const policy of ['return-existing','reject']) for (const other of ['v1','v2']) {
        const run = 'dbos-'+policy+'-'+other
        const start = DBOS.startWorkflow(publish,{workflowID:run, workflowIDReusePolicy:policy})
        if (a) {
          const handle = await start(run,'v1')
          assert.equal(await handle.getResult(),'A-v1')
          await wait(run+'-done')
          await effects(run,['A-v1'])
        } else {
          await wait(run+'-committed')
          let handle
          if (policy==='reject') await assert.rejects(start(run,other),e=>errors.isWorkflowIDInUseError(e))
          else handle = await start(run,other)
          const status = await DBOS.getWorkflowStatus(run)
          assert.deepEqual(status.input,[run,'v1'])
          assert.equal(status.status,'PENDING')
          await mark(run+'-release')
          const result = handle ? await handle.getResult() : 'rejected'
          assert.equal(result,policy==='reject' ? 'rejected' : 'A-v1')
          console.log(run,'B requested',other,'stored',status.input[1],'returned',result)
          await mark(run+'-done')
        }
      }
    } finally { await DBOS.shutdown() }
  }
  async function dynamic() {
    const {StateGraph,Annotation,START,END,interrupt,Command} = load('@langchain/langgraph')
    const {PostgresSaver} = load('@langchain/langgraph-checkpoint-postgres')
    const checkpointer = new PostgresSaver(pool)
    if (a) await checkpointer.setup()
    const state = Annotation.Root({run:Annotation(),approval:Annotation(),receipt:Annotation()})
    const graph = new StateGraph(state)
      .addNode('review',({run})=>({approval:interrupt({run})}))
      .addNode('publish',async ({run,approval})=>{
        assert.equal(approval,'v1')
        await mark(run+'-entered-'+id)
        return {receipt:await send(run,approval,run.endsWith('keyed'))}
      })
      .addEdge(START,'review').addEdge('review','publish').addEdge('publish',END)
      .compile({checkpointer})
    await ready()
    for (const method of ['resume','answer','locked','drop']) for (const guard of ['plain','keyed']) {
      const serialize = ['locked','drop'].includes(method)
      const run = 'lang-'+method+'-'+guard
      const config = {configurable:{thread_id:run},durability:'sync'}
      const answer = () => new Command({resume:'v1'})
      if (a) {
        const opened = await graph.invoke({run},config)
        assert.equal(opened.__interrupt__.length,1)
        if (serialize) assert.equal(await lock(),true)
        const result = await graph.invoke(answer(),config)
        if (holder) await disconnect()
        assert.equal(result.receipt,'A-v1')
        const duplicate = method!=='locked'
        const second = await query('select 1 from barriers where label=$1',[engine+':'+run+'-entered-B'])
        assert.equal(second.length,duplicate ? 1 : 0)
        await effects(run,guard==='plain' && duplicate ? ['A-v1','B-v1'] : ['A-v1'])
      } else {
        await wait(run+'-committed')
        try {
          const snapshot = await graph.getState(config)
          assert.deepEqual(snapshot.next,['publish'])
          if (serialize) {
            const acquired = await lock()
            assert.equal(acquired,method==='drop')
            if (!acquired) { console.log(run,'B declined busy thread'); continue }
          }
          const result = await graph.invoke(method==='answer' ? answer() : null,config)
          console.log(run,'B returned',result.receipt)
          assert.equal(result.receipt,guard==='plain' ? 'B-v1' : 'A-v1')
        } finally {
          if (holder) await disconnect()
          await mark(run+'-release')
        }
      }
    }
  }
}
