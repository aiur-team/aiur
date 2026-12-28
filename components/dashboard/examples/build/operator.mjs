// Bundle one portable, synthetic exercise. No host, registry, network, production route or project write.
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { readFileSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { basename, resolve, sep } from 'node:path'
import { installedHost } from './installed.mjs'
import { operatorFrames } from './operator-frame.mts'

const [consumerPath,toolsPath,target]=process.argv.slice(2)
assert(consumerPath && toolsPath && target,'Pass the extracted consumer, tools and a new output HTML path')
const root=resolve(consumerPath), modules=resolve(root,'node_modules')
const packages=createRequire(resolve(root,'package.json'))
const tools=createRequire(resolve(toolsPath,'package.json'))
const local=(file)=>resolve(import.meta.dirname,file)
const text=(file)=>readFileSync(file,'utf8')
const content=(body)=>body.replaceAll('&','&amp;').replaceAll('<','&lt;')
// Its other imports are types only. The build below fails if one of them reaches the checkout.
const executor=text(local('operator-executor.ts')).replace("'../../src/build-executor.ts'","'@aiur/dashboard/build-executor'")
const script=await tools('esbuild').build({
  stdin:{contents:installedHost(local('operator-host.ts')),resolveDir:root,loader:'ts'}, absWorkingDir:root,
  plugins:[{name:'sample',setup(build) {
    build.onResolve({filter:/^\.\/operator-(ticket|executor)\.ts$/},({path})=>({path:path.slice(11,-3),namespace:'demo'}))
    build.onLoad({filter:/^ticket$/,namespace:'demo'},()=>({contents:installedHost(local('operator-ticket.ts')),resolveDir:root,loader:'ts'}))
    build.onLoad({filter:/^executor$/,namespace:'demo'},()=>({contents:executor,resolveDir:root,loader:'ts'}))
  }}],
  format:'iife', target:'es2024', bundle:true, minify:true, write:false, metafile:true,
  legalComments:'inline', nodePaths:[modules],
})
const entries=Object.keys(script.metafile.inputs).map(file=>resolve(root,file))
const allowed=resolve(modules,'@aiur')+sep
assert(entries.every(file=>file.startsWith(allowed) || file===resolve(root,'<stdin>') || ['ticket','executor'].some(name=>file===resolve(root,'demo:'+name))))
for (const owner of ['dashboard','build-activity-board','ticket-details','conversation-widget','request-widget','group-build-order']) {
  assert(entries.some(file=>file.startsWith(allowed+owner+sep)), 'Missing installed package '+owner)
}
const code=script.outputFiles[0].text
assert(!/<\/script|\/workspace|XMLHttpRequest|WebSocket|\bfetch\(|(?:local|session)Storage/i.test(code))
const hash=(body)=>createHash('sha256').update(body)
const policy=[
  "default-src 'none'", "base-uri 'none'", "form-action 'none'", "connect-src 'none'",
  "script-src 'sha256-"+hash(code).digest('base64')+"'", "style-src 'unsafe-inline'", "font-src data:", "img-src data:",
].join('; ')
const encoded=JSON.stringify(await operatorFrames(root)).replaceAll('<','\\u003c')
assert(!/private-|secret-|Not for export|admitted-|repository_url|Bearer |https?:|\/workspace\b|access_token/i.test(encoded))
const styles=['build-fonts','build','build-list','build-timeline','build-gantt','build-order',
  'build-ticket','build-fleet','build-usage','build-executor'].map(name=>packages.resolve('@aiur/dashboard/'+name+'.css'))
styles.push(packages.resolve('@aiur/group-build-order/review.css'),local('operator.css'))
const css=styles.map(text).join('\n')
assert(!/<\/style|@import\s|url\((?!['"]?data:|%23n\))/i.test(css))
const owners=['dashboard','build-activity-board','ticket-details','conversation-widget','request-widget','group-build-order',
  'run-snapshots','fleet-view','group-quota','group-telemetry']
const licenses=new Set(owners.flatMap(name=>['NOTICE','LICENSE'].map(file=>text(resolve(allowed,name,file)))))
const notices=content(owners.map(name=>'@aiur/'+name).join(', ')+'\n'+[...licenses].join('\n'))

const html=`<!doctype html>
<html lang="en"><head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="${policy}">
<meta name="referrer" content="no-referrer">
<title>Aiur · Build · Offline demo</title>
<style>${css}</style>
</head><body>
<div id="host"></div>
<div id="demo" hidden>
  <details id="options">
    <summary aria-label="Offline demo options"><span>Offline </span>demo</summary>
    <div>
      <strong>Offline demo</strong>
      <p>Open ticket #5 to chat with the designer, or the bar below for a sample Executor. Only this page sees your messages and choices.</p>
      <button type="button" id="advance">Next update</button>
      <button type="button" id="stop">End access</button>
    </div>
  </details>
</div>
<div id="ended" hidden tabindex="-1">
  <h1>Access ended</h1>
  <p>Reload to start a new offline demo.</p>
</div>
<noscript>This offline demo requires JavaScript.</noscript>
<pre hidden>${notices}</pre>
<script id="frames" type="application/json">${encoded}</script>
<script>${code}</script>
</body></html>`
assert(!/<iframe|<script [^>]*src=|<link\s|\/workspace|file:\/\//i.test(html))
writeFileSync(target,html,{flag:'wx'})
console.log(basename(target),Buffer.byteLength(html),'bytes',hash(html).digest('hex'))
