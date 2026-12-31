// Only local files are installed. The HTTP fixture runs on a Unix socket under an isolated TMPDIR.
import assert from 'node:assert/strict'
import { execFile } from 'node:child_process'
import { createServer } from 'node:http'
import { once } from 'node:events'
import { mkdirSync, readdirSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { promisify } from 'node:util'
import { pathToFileURL } from 'node:url'
import { baseEnv, bytes, control, filesMatch, fixture, home, npm, packPath, planPath, player,
  read, save, sha } from './shared.mjs'

const clean = join(home, 'installed')
mkdirSync(clean)
const plan = read(planPath)
const { tip, prior, previous, H1, H3 } = read(fixture)
const registry = join(home, 'registry', 'player-exit')
const receipt = read(join(registry, 'trace.json'))
assert.equal(receipt.details.final, 2)
assert.equal(receipt.details.selected, 1)
assert.equal(receipt.state.at(-1).reply.result.kind, 'current')
assert.deepEqual(receipt.state.at(-1).reply.result.verified, [control, player])
const run = promisify(execFile)
const modules = [control, player]
const files = ['index.mjs', 'package.json', 'source.json']
function tree(base, source) {
  return modules.map(name => {
    const root = source ? join(base, name === control ? 'code' : 'app') : join(base, 'node_modules', name)
    assert.deepEqual(readdirSync(root).sort(), files)
    return [name, ...files.map(file => [file, sha(bytes(join(root, file)))])]
  })
}
function identity(contents) {
  return 'sha512:' + sha(JSON.stringify(contents))
}

async function install(tag, dir, targets, revision) {
  assert(filesMatch(dir, targets))
  const expected = tree(join(home, tag), true)
  const path = join(clean, tag)
  mkdirSync(path)
  save(join(path, 'package.json'), { private: true, type: 'module' })
  npm(path, 'install', ...modules.map(name => packPath(dir, name)))
  const actual = tree(path, false)
  assert.deepEqual(actual, expected)
  for (const name of modules) assert.equal(read(join(path, 'node_modules', name, 'source.json')).commit, revision)
  const entry = pathToFileURL(join(path, 'node_modules', player, 'index.mjs'))
  const { play } = await import(entry.href)
  return { revision, digest: identity(expected), path, play }
}
export const builds = {
  new: await install('new', registry, plan.targets, tip),
  prior: await install('prior', join(home, 'prior'), prior, H3),
  old: await install('old', join(home, 'old'), previous, H1)
}
assert.equal(new Set(Object.values(builds).map(b => b.digest)).size, 3)

// A capture records what the route actually returned. A browser or real backend is never used.
export async function clients(use) {
  const socket = join(tmpdir(), 'play.sock')
  assert(Buffer.byteLength(socket) < 104)
  let routeTable, serial = 0
  const observed = []
  const server = createServer((req, res) => {
    const { pathname, searchParams } = new URL(req.url, 'http://fixture.invalid')
    const target = routeTable[pathname]
    const id = req.headers['x-probe']
    if (!target || target.unavailable) {
      res.writeHead(503).end()
      return
    }
    const pack = builds[target.tag]
    let x = Number(searchParams.get('x')), previous = Number(searchParams.get('previous'))
    const states = []
    for (const frame of searchParams.get('frames').split(',').map(Number)) {
      const row = pack.play({ x, previous: target.dropPrevious ? -1 : previous,
        frame, pressed: searchParams.get('pressed') === '1' })
      states.push(row)
      x = row.x
      previous = frame
    }
    const response = { id, path: pathname, instance: target.instance,
      source: pack.revision, digest: identity(tree(pack.path, false)), states }
    observed.push(response)
    res.writeHead(200, { 'Content-Type': 'application/json' })
    res.end(JSON.stringify(response))
  })
  server.listen(socket)
  await once(server, 'listening')
  try {
    return await use(async (routes, path) => {
      routeTable = routes
      const id = 'P' + (++serial)
      const { stdout } = await run(process.execPath, ['probe.mjs', socket, path, id], {
        env: baseEnv, timeout: 8000, encoding: 'utf8'
      })
      const answer = JSON.parse(stdout)
      if (answer.status === 200) assert.deepEqual(answer.receipt, observed.at(-1))
      return answer
    })
  } finally {
    await new Promise(resolve => server.close(resolve))
  }
}
