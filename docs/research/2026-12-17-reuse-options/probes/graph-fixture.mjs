// Only the loop experiments use this disposable, local database. No TCP or inherited settings.
import assert from 'node:assert/strict'
import {spawn, spawnSync} from 'node:child_process'
import {mkdtempSync, readFileSync, rmSync} from 'node:fs'
import {join} from 'node:path'

const port = 54876

export function connection() {
  const socket = process.cwd()
  assert.match(socket, /^\/tmp\/aiur-replay-[a-zA-Z0-9]{6}$/)
  return 'postgresql://tester@localhost:' + port + '/postgres?host=' + encodeURIComponent(socket)
}

export async function isolated(root, file, trial) {
  const bin = join(root, 'db/node_modules/@embedded-postgres/linux-x64/native/bin')
  const temp = mkdtempSync('/tmp/aiur-replay-')
  const data = join(temp, 'pg')
  const options = {cwd:temp, env:{HOME:temp, LANG:'C', PATH:'/usr/bin:/bin'}, timeout:60000}
  function pg(name, ...args) {
    const r = spawnSync(join(bin,name), ['-D', data, ...args], {...options, encoding:'utf8'})
    if (r.error) throw r.error
    if (r.status !== 0) throw Error(r.stderr || r.stdout)
  }
  function worker(engine, run, action, status=0) {
    const r = spawnSync(process.execPath, [file, root, 'worker', engine, run, action], {...options, encoding:'utf8'})
    if (r.error) throw r.error
    if (r.status !== status) throw Error([engine,run,action,r.status,r.stdout,r.stderr].join(' '))
  }
  async function pair(engine) {
    const workers = ['A','B'].map(id=>new Promise((resolve,reject)=>{
      const child = spawn(process.execPath,[file,root,'worker',engine,id],{...options,stdio:'inherit'})
      child.on('error', reject)
      child.on('close', (code,signal)=>code===0 ? resolve() : reject(Error([engine,id,code,signal].join(' '))))
    }))
    for (const result of await Promise.allSettled(workers)) if (result.status==='rejected') throw result.reason
  }
  let started = false
  try {
    pg('initdb','--locale=C','-E','UTF8','-A','trust','-U','tester')
    pg('pg_ctl','-l',join(temp,'pg.log'),'-o',
      "-k " + temp + " -c listen_addresses='' -c unix_socket_permissions=0700 -p " + port, '-w','start')
    started = true
    const events = name => readFileSync(join(temp, name+'.log'),'utf8').trim().split('\n')
    await trial({worker, events, pair})
  } finally {
    if (started) pg('pg_ctl','-m','fast','-w','stop')
    rmSync(temp, {recursive:true})
  }
}
