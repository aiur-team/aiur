// Bundle one portable page with two synthetic projects. No host, network, route or project write.
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { readFileSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { basename, resolve, sep } from 'node:path'
import { snapshot } from './owner.mts'

type Planning = typeof import('../../../build-activity-board/src/planning.ts')

function rename(value: unknown, from: string, to: string) {
  if (!value || typeof value !== 'object') return
  for (const [key,item] of Object.entries(value)) {
    if (typeof item === 'string') Object.assign(value,{ [key]:item.replaceAll(from,to) })
    else rename(item,from,to)
  }
}

/** The same ticket numbers in another repository, projected by the actual Planning owner. */
export function projectFrame(planning: Planning, repository: string, title: string) {
  return snapshot(planning,false,0,1,{ configure(read) {
    rename(read,read.current.repository,repository)
    rename(read,'Work ',title + ' ')
  } })
}

/** One page from the installed packages. It fails if a module comes from the checkout. */
export async function projectPage(consumer: string, toolsRoot: string) {
  const root = resolve(consumer), modules = resolve(root,'node_modules'), allowed = resolve(modules,'@aiur') + sep
  const packages = createRequire(resolve(root,'package.json')), tools = createRequire(resolve(toolsRoot,'package.json'))
  // Type-check against the checkout. The browser uses the installed entry points.
  const contents = readFileSync(resolve(import.meta.dirname,'project-host.ts'),'utf8')
    .replace(/'\.\.\/\.\.\/src\/([\w-]+)\.ts'/g,"'@aiur/dashboard/$1'")
  const built = await tools('esbuild').build({
    stdin:{ contents,resolveDir:root,loader:'ts' }, absWorkingDir:root, nodePaths:[modules],
    format:'iife', target:'es2024', bundle:true, minify:true, write:false, metafile:true, legalComments:'inline',
  })
  const inputs = Object.keys(built.metafile.inputs).map(file => resolve(root,file)).filter(file => file !== resolve(root,'<stdin>'))
  assert(inputs.every(file => file.startsWith(allowed)),'Every module comes from an installed package')
  for (const name of ['dashboard/dist/build-projects.js','dashboard/dist/build.js','ticket-details/']) {
    assert(inputs.some(file => file.startsWith(allowed + name)),'Missing ' + name)
  }
  const code: string = built.outputFiles[0].text
  assert(!/<\/script|XMLHttpRequest|WebSocket|\bfetch\(|(?:local|session)Storage|document\.cookie/i.test(code))
  // The installed Build Activity Board projects both plans before the page opens.
  const planning: Planning = packages(resolve(allowed,'build-activity-board/dist/planning.js'))
  const frames = await Promise.all([['studio/north','North'],['studio/south','South']]
    .map(([repository,title]) => projectFrame(planning,repository,title)))
  const css = ['build-fonts','build','build-list','build-timeline','build-ticket','build-projects']
    .map(name => readFileSync(packages.resolve('@aiur/dashboard/' + name + '.css'),'utf8')).join('\n')
  const hash = createHash('sha256').update(code).digest('base64')
  const policy = "default-src 'none'; script-src 'sha256-" + hash + "'; style-src 'unsafe-inline'; font-src data:; img-src data:; connect-src 'none'; base-uri 'none'; form-action 'none'"
  return `<!doctype html>
<html lang="en"><head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="${policy}">
<title>Aiur · Projects · Offline demo</title>
<style>body{margin:0}${css}</style>
</head><body>
<div id="host"></div>
<script id="frames" type="application/json">${JSON.stringify(frames).replaceAll('<','\\u003c')}</script>
<script>${code}</script>
</body></html>`
}

if (import.meta.main) {
  const [consumer,tools,target] = process.argv.slice(2)
  assert(consumer && tools && target,'Pass the extracted consumer, tools and a new output HTML path')
  writeFileSync(target,await projectPage(consumer,tools),{ flag:'wx' })
  console.log(basename(target),'written')
}
