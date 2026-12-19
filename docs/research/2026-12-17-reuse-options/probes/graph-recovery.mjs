// Research fixture only. Never connects to a configured database. See GRAPHS.md.
import assert from 'node:assert/strict'
import {spawnSync} from 'node:child_process'
import {appendFileSync, mkdtempSync, readFileSync, rmSync, writeFileSync} from 'node:fs'
import {createRequire} from 'node:module'
import {resolve, join} from 'node:path'

const root = resolve(process.argv[2])
const from = (name) => createRequire(join(root, name, 'package.json'))
const bin = join(root, 'db/node_modules/@embedded-postgres/linux-x64/native/bin')
const port = 54876

// Deliberately disposable target. Keep the database and simulated receiver separate.
if (process.argv[3] !== 'worker') {
  const temp = mkdtempSync('/tmp/aiur-replay-')
  const data = join(temp, 'pg')
  const pg = (name, ...args) => {
    const r = spawnSync(join(bin,name), ['-D', data, ...args], {
      cwd:temp, env:{HOME:temp, LANG:'C', PATH:'/usr/bin:/bin'}, encoding:'utf8', timeout:60000
    })
    if (r.status !== 0) throw Error(r.stderr || r.stdout || r.error)
  }
  pg('initdb','--locale=C','-E','UTF8','-A','trust','-U','tester')
  pg('pg_ctl','-l',join(temp,'pg.log'),'-o',
    "-k " + temp + " -c listen_addresses='' -c unix_socket_permissions=0700 -p " + port, '-w','start')
  try {
    function worker(engine, run, action, status=0) {
      const r = spawnSync(process.execPath, [import.meta.filename, root, 'worker', engine, run, action], {
        cwd:temp, env:{HOME:temp, LANG:'C', PATH:'/usr/bin:/bin'}, encoding:'utf8', timeout:30000
      })
      if (r.status !== status) throw Error([engine, run, action, r.status, r.error, r.stdout, r.stderr].join(' '))
    }
    const events = name => readFileSync(join(temp, name+'.log'),'utf8').trim().split('\n')
    worker('langdb','join','ask')
    worker('langdb','join','respond')
    const log = events('join')
    assert.deepEqual(log.slice(0,2).sort(), ['art','code'])
    assert.deepEqual(log.slice(2), ['gate','gate','applied'])
    console.log('LangGraph after human interrupt and process replacement:', log.join(' '))
    for (const engine of ['langdb','durable']) for (const mode of ['plain','keyed','opaque','before']) {
      const run = engine + '-' + mode
      worker(engine, run, 'crash', 42)
      const occurred = mode === 'before' ? ['prepared','reserved'] : ['prepared','send','effect']
      assert.deepEqual(events(run), occurred)
      worker(engine, run, 'resume')
      const attempts = events(run)
      const after = ['before','opaque'].includes(mode) ? ['unknown'] : ['send',mode === 'keyed' ? 'dedup' : 'effect']
      assert.deepEqual(attempts, [...occurred,...after])
      console.log(run, attempts.join(' '))
    }
  } finally {
    pg('pg_ctl','-m','fast','-w','stop')
    rmSync(temp, {recursive:true})
  }
} else {
  const [engine, run, action] = process.argv.slice(4)
  const socket = process.cwd()
  assert.match(socket, /^\/tmp\/aiur-replay-[a-zA-Z0-9]{6}$/)
  const url = 'postgresql://tester@localhost:' + port + '/postgres?host=' + encodeURIComponent(socket)
  const record = msg => appendFileSync(run+'.log', msg+'\n')
  const prepare = async () => { record('prepared'); return 'input-v1' }
  const opaque = run.endsWith('opaque') || run.endsWith('before')
  const expected = opaque ? 'unknown' : 'accepted'
  async function send(input) {
    assert.equal(input, 'input-v1')
    // Simulated caller-side reservation for a receiver offering neither keys nor lookup.
    if (opaque) {
      try { writeFileSync(run+'.intent', input, {flag:'wx'}) }
      catch (e) {
        if (e.code !== 'EEXIST') throw e
        record('unknown')
        return 'unknown'
      }
      if (run.endsWith('before')) { record('reserved'); process.exit(42) }
    }
    record('send')
    if (run.endsWith('keyed')) {
      // The exclusive file creation IS the receiver's action, keyed to this logical effect.
      try { writeFileSync(run+'.once', input, {flag:'wx'}) }
      catch (e) {
        if (e.code !== 'EEXIST') throw e
        assert.equal(readFileSync(run+'.once','utf8'), input)
        record('dedup')
        return 'accepted'
      }
    }
    record('effect')
    if (action === 'crash') process.exit(42) // receiver accepted, step has no return value yet
    return 'accepted'
  }
  const {Pool} = from(engine)('pg')
  const pool = new Pool({connectionString:url})
  const {rows} = await pool.query('select inet_server_addr() is null as local, current_setting(\'listen_addresses\') as bind')
  assert.deepEqual(rows, [{local:true, bind:''}])
  if (engine === 'durable') {
    const {DBOS} = from(engine)('@dbos-inc/dbos-sdk')
    DBOS.setConfig({name:'aiur-study', systemDatabaseUrl:url, systemDatabasePool:pool,
      enableOTLP:false, tracingEnabled:false, logLevel:'error', applicationVersion:'replay1'})
    const deliver = DBOS.registerWorkflow(async function deliver() {
      const input = await DBOS.runStep(prepare,{name:'prepare',retriesAllowed:false})
      return await DBOS.runStep(() => send(input),{name:'send',retriesAllowed:false})
    })
    await DBOS.launch()
    try {
      const handle = action === 'crash'
        ? await DBOS.startWorkflow(deliver,{workflowID:run})()
        : DBOS.retrieveWorkflow(run) // launch already initiates pending work recovery
      assert.equal(await handle.getResult(), expected)
    } finally { await DBOS.shutdown() }
  } else {
    const {StateGraph, Annotation, START, END, interrupt, Command} = from(engine)('@langchain/langgraph')
    const {PostgresSaver} = from(engine)('@langchain/langgraph-checkpoint-postgres')
    const checkpointer = new PostgresSaver(pool)
    await checkpointer.setup()
    const config = {configurable:{thread_id:run}, durability:'sync'}
    if (run === 'join') {
      const state = Annotation.Root({art:Annotation(), code:Annotation(), approved:Annotation()})
      const graph = new StateGraph(state)
        .addNode('render', () => { record('art'); return {art:'art-v1'} })
        .addNode('build', () => { record('code'); return {code:'code-v1'} })
        .addNode('review', ({art,code}) => {
          assert.equal(art + '/' + code, 'art-v1/code-v1')
          record('gate')
          const response = interrupt({art, code})
          assert.deepEqual(response, {accept:[art,code]})
          record('applied')
          return {approved:true}
        })
        .addEdge(START,'render').addEdge(START,'build')
        .addEdge(['render','build'],'review').addEdge('review',END).compile({checkpointer})
      if (action === 'ask') {
        const result = await graph.invoke({approved:false},config)
        assert.equal(result.__interrupt__.length, 1)
      } else {
        const answer = new Command({resume:{accept:['art-v1','code-v1']}})
        assert.equal((await graph.invoke(answer,config)).approved, true)
      }
    } else {
      const state = Annotation.Root({input:Annotation(), result:Annotation()})
      const graph = new StateGraph(state)
        .addNode('prepare', async () => ({input:await prepare()}))
        .addNode('send', async ({input}) => ({result:await send(input)}))
        .addEdge(START,'prepare').addEdge('prepare','send').addEdge('send',END).compile({checkpointer})
      const result = await graph.invoke(action === 'crash' ? {result:'pending'} : null, config)
      assert.equal(result.result, expected)
    }
  }
  if (!pool.ended) await pool.end()
}
