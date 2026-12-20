// Disposable Node packaging experiment. No Aiur component, real provider or registry.
import assert from 'node:assert/strict'
import {execFileSync} from 'node:child_process'
import {mkdtempSync, mkdirSync, rmSync, writeFileSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join, resolve} from 'node:path'
import {createHash} from 'node:crypto'

const compiler = resolve('website/node_modules/typescript/bin/tsc')
const base = mkdtempSync(join(tmpdir(), 'v1-doc-fixture-'))
const src = join(base,'src')
const write = (dir, name, data) => writeFileSync(join(dir,name), data)
const run = (cwd, program, ...args) => execFileSync(program,args,{
  cwd, encoding:'utf8', stdio:['ignore','pipe','pipe'], timeout:30000,
  env:{PATH:process.env.PATH, HOME:base, npm_config_offline:'true',
    npm_config_cache:join(base,'cache'), npm_config_ignore_scripts:'true',
    npm_config_audit:'false', npm_config_fund:'false'}
}).trim()
const node = (cwd,...args) => run(cwd,process.execPath,...args)
const manifest = ext => JSON.stringify({name:'offline-example',version:'0.0.0',private:true,
  type:'module',exports:'./show.'+ext,files:['show.'+ext,'word.'+ext]})

try {
  mkdirSync(src)
  write(src,'word.ts','export const word: string = "sample"')
  write(src,'show.ts','import {word} from "./word.ts"\nexport const show = (): string => word')
  write(src,'show.test.ts', 'import {show} from "./show.ts"\nif (show() !== "sample") throw Error("wrong")')
  node(src,'--test','show.test.ts')
  console.log('Source example passes',process.version,'npm',run(base,'npm','--version'),
    'TypeScript',node(base,compiler,'--version'))

  // Install two different packs in two empty consumers, each with its own cache key.
  function consume(dir, ext) {
    write(dir,'package.json',manifest(ext))
    const tar = join(dir,run(dir,'npm','pack','--silent'))
    const target = join(base,'consumer-'+ext)
    mkdirSync(target)
    write(target,'package.json','{"private":true}')
    run(target,'npm','install','--offline','--ignore-scripts',tar)
    const result=node(target,'--input-type=module','-e','import {show} from "offline-example";console.log(show())')
    assert.equal(result,'sample')
    return createHash('sha256').update(result).digest('hex')
  }
  assert.throws(()=>consume(src,'ts'),e=>String(e.stderr).includes('ERR_UNSUPPORTED_NODE_MODULES_TYPE_STRIPPING'))
  console.log('Raw TS install refused at import (expected on Node 24)')
  const built=join(base,'built')
  node(src,compiler,'--target','es2022','--module','nodenext','--strict',
    '--rewriteRelativeImportExtensions','--outDir',built,'show.ts','word.ts')
  const digest=consume(built,'js')
  console.log('Compiled ESM import passed in independent consumer. Output SHA-256',digest)
} finally {
  rmSync(base,{recursive:true,force:true})
}
