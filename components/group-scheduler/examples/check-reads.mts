// Loaded before one local check, with --import. It writes down which files this process asks for, one JSON line each.
// It sees Node's own file calls and module loads. What it knows that it cannot follow becomes a gap.
// It cannot see files that Node opens by itself. So a nearer package.json that is missing now leaves no line.
// The command also refuses programs, threads and native code for the whole process, so a start that nobody names here fails.
import childProcess from 'node:child_process'
import dgram from 'node:dgram'
import dns from 'node:dns'
import fs from 'node:fs'
import module, { syncBuiltinESMExports } from 'node:module'
import net from 'node:net'
import { basename, dirname, isAbsolute, join, relative, resolve, sep } from 'node:path'
import sqlite from 'node:sqlite'
import { fileURLToPath, pathToFileURL } from 'node:url'
import workers from 'node:worker_threads'

/** One line of the record. `end` is the last line of a process that reached its own end. */
export type Line = { read: string } | { gap: string } | { end: number }

const file = process.env.AIUR_CHECK_READS!, root = process.env.AIUR_CHECK_ROOT!, scratch = process.env.AIUR_CHECK_SCRATCH!
const append = fs.appendFileSync, real = fs.realpathSync.native, exists = fs.existsSync, seen = new Set<string>()
function note(line: Line) {
  const text = JSON.stringify(line)
  if (!seen.has(text)) append(file, text + '\n')
  seen.add(text)
}
const inside = (path: string, folder: string) => path === folder || path.startsWith(folder + sep)
/** Resolve links first, so that no other name hides a project file. */
function locate(value: unknown) {
  const path = value instanceof URL ? fileURLToPath(value) : value instanceof Uint8Array ? Buffer.from(value).toString() : value
  if (typeof path !== 'string') return
  const full = resolve(path)
  // Use the original text. In link/../file the link decides, and a tidied path has lost it.
  try { return { path: real(path), full, found: true } } catch { return { path: full, full, found: false } }
}
function opened(value: unknown, folder = false) {
  // A number or a handle is a file that this process has already opened by name.
  if (typeof value === 'number' || typeof (value as { fd?: unknown })?.fd === 'number') return
  const at = locate(value)
  if (!at) return note({ gap: 'a file without a readable name' })
  if (inside(at.path, scratch)) return
  // A link decides which file is read, and the real name does not show it.
  if (at.full !== at.path && inside(at.full, root)) note({ gap: 'link ' + relative(root, at.full) })
  const name = inside(at.path, root) ? relative(root, at.path) || '.' : at.path
  if (isAbsolute(name)) return note({ gap: 'outside the checkout: ' + name })
  note(folder ? { gap: 'folder ' + name } : at.found ? { read: name } : { gap: 'absent ' + name })
}

type Calls = Record<string, (...args: unknown[]) => unknown>
function watch(target: object, names: string[], look: (args: unknown[], target: unknown) => void) {
  const calls = target as Calls
  for (const name of names) {
    const call = calls[name]
    if (typeof call !== 'function') continue
    const watched = function (this: unknown, ...args: unknown[]) { look(args, this); return call.apply(this, args) }
    calls[name] = Object.defineProperties(watched, Object.getOwnPropertyDescriptors(call))
  }
}
/** Every call of Node that takes a path, by name, so that a call that is new to us is watched too. */
const callsOf = (target: object) => Object.getOwnPropertyNames(target).filter(name => /^[a-z]/.test(name) && typeof Object.getOwnPropertyDescriptor(target, name)!.value === 'function')
const folders = /^(?:readdir|opendir|cp|rmdir|watch|watchFile)(?:Sync)?$/, pairs = /^(?:rename|link|copyFile|cp|symlink)(?:Sync)?$/
for (const call of [fs.realpath, fs.realpathSync]) watch(call, ['native'], ([path]) => opened(path))
for (const calls of [fs, fs.promises]) for (const name of callsOf(calls)) {
  if (/^glob/.test(name)) watch(calls, [name], () => note({ gap: 'folder search' }))
  else watch(calls, [name], ([path, to]) => { opened(path, folders.test(name)); if (pairs.test(name)) opened(to) })
}
watch(childProcess, callsOf(childProcess), ([name]) => note({ gap: 'program ' + basename(String(name)) }))
// Each start that is not synchronous ends here, also the promise forms, which never pass through the calls above.
watch(childProcess.ChildProcess.prototype, ['spawn'], ([how]) => note({ gap: 'program ' + basename(String((how as { file?: string })?.file)) }))
watch(net.Socket.prototype, ['connect'], () => note({ gap: 'network' }))
for (const calls of [dns, dns.promises]) watch(calls, callsOf(calls).filter(name => /^(?:lookup|resolve|reverse)/.test(name)), () => note({ gap: 'network' }))
watch(dgram.Socket.prototype, ['bind', 'connect', 'send'], () => note({ gap: 'network' }))
watch(process, ['loadEnvFile'], ([path = '.env']) => opened(path))
watch(process, ['execve'], ([name]) => note({ gap: 'program ' + basename(String(name)) }))
watch(process, ['chdir'], ([path]) => opened(path, true))
watch(process, ['setSourceMapsEnabled'], () => note({ gap: 'source maps' }))
watch(module, ['setSourceMapsSupport'], () => note({ gap: 'source maps' }))
// A loader runs in a thread of its own, where none of this is watched.
watch(module, ['register'], () => note({ gap: 'loader thread' }))
const find = module.findPackageJSON
module.findPackageJSON = (...args) => {
  let found
  // It can also throw, and a check can catch that.
  try { return found = find(...args) } finally { if (found) opened(found); else note({ gap: 'absent package.json for ' + String(args[0]) }) }
}
watch(process, ['dlopen', 'binding'], ([name]) => note({ gap: 'native code' + (typeof name === 'string' ? ' ' + name : '') }))
workers.Worker = class extends workers.Worker { constructor(...args: ConstructorParameters<typeof workers.Worker>) { note({ gap: 'worker thread' }); super(...args) } }
// Node keeps the original class in a named import of node:sqlite, so watch its methods instead. A database that is never used reads nothing.
const database = sqlite.DatabaseSync.prototype
watch(database, Object.getOwnPropertyNames(database).filter(name => !['constructor', 'location', 'close', 'open'].includes(name) &&
  typeof Object.getOwnPropertyDescriptor(database, name)!.value === 'function'), ([sql], db) => {
  const path = (db as sqlite.DatabaseSync).isOpen && (db as sqlite.DatabaseSync).location()
  if (path) opened(path)
  // A database can open more files by itself.
  if (/\battach\b/i.test(String(sql))) note({ gap: 'attached database' })
})
watch(database, ['loadExtension'], () => note({ gap: 'native code' }))
syncBuiltinESMExports()

/** The file that this name means as an address. Some plain file names are no valid address. */
function addressed(name: string, from: string) {
  try { return [fileURLToPath(new URL(name, pathToFileURL(from + sep)))] } catch { return [] }
}
module.registerHooks({ resolve(name, context, next) {
  const shown = (path: string) => inside(path, root) ? relative(root, path) : path
  const from = context.parentURL?.startsWith('file:') ? dirname(fileURLToPath(context.parentURL)) : root
  // An import is an address, and a require is a plain path. Both readings count.
  const asked = /^\.{0,2}\//.test(name) ? [resolve(from, name), ...addressed(name, from)] : undefined
  let found
  try { found = next(name, context) } catch (error) {
    note({ gap: 'absent ' + (asked ? shown(asked[0]) : name) })
    throw error
  }
  if (found.url.startsWith('node:')) { if (found.url === 'node:wasi') note({ gap: 'native code wasi' }) }
  // Another file could take the place of a short name, and a package name depends on more manifests.
  else if (asked && !asked.some(path => locate(path)?.path === locate(new URL(found.url))?.path)) note({ gap: 'short module name ' + shown(asked[0]) })
  else if (!asked && !/^(?:file|data):/.test(name)) note({ gap: 'package ' + name })
  return found
}, load(url, context, next) {
  if (url.startsWith('file:')) {
    const at = locate(new URL(url))!
    opened(at.path)
    // Node reads the nearest manifest itself. Without one only the ending .mjs or .mts says how this file is read.
    let folder = dirname(at.path)
    while (!exists(join(folder, 'package.json')) && inside(dirname(folder), root)) folder = dirname(folder)
    const manifest = join(folder, 'package.json')
    if (exists(manifest)) opened(manifest)
    else if (!/\.m[jt]s$/.test(at.path)) note({ gap: 'no package.json for ' + relative(root, at.path) })
    // The test runner opens saved snapshots without these calls.
    if (exists(at.path + '.snapshot')) opened(at.path + '.snapshot')
  }
  return next(url, context)
} })
process.on('exit', code => note({ end: code }))
