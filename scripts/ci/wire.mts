import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { cpSync, existsSync, lstatSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, isAbsolute, join } from 'node:path'
import { wireFixture, wireFolder } from './inputs.mts'

// Review sources, checksums and build scripts together before accepting new inputs.
const reviewed = {
  'Cargo.toml': '3604963414a644c91aab25bbbda8e17a411256ec2477ac7e11b5ce8b617f9582',
  'Cargo.lock': '6e8641dcba15ab416b93ce6d6cc964204328a03bff4424f42e1c44584600bfe5',
}

// Cargo reads configuration in every ancestor of its working directory.
function checkParents(work: string) {
  for (let path = realpathSync(work); ; path = dirname(path)) {
    if (['config', 'config.toml'].some(file => existsSync(join(path, '.cargo', file)))) {
      throw Error('Choose a temporary directory without inherited Cargo configuration')
    }
    if (path === dirname(path)) return
  }
}

function stage(folder: string) {
  mkdirSync(folder, { recursive: true })
  for (const [name, digest] of Object.entries(reviewed)) {
    const data = readFileSync(wireFolder + name)
    if (createHash('sha256').update(data).digest('hex') !== digest) throw Error('Review Rust wire dependencies in ' + name)
    writeFileSync(join(folder, name), data)
  }
  writeFileSync(join(folder, 'reader.rs'), '')
}

function restore(home: string, source?: string) {
  if (!source || !isAbsolute(source)) throw Error('Missing Rust wire evidence. Prepare AIUR_WIRE_HOME as described in TESTING.md.')
  if (!lstatSync(source).isDirectory() || !lstatSync(join(source, 'registry')).isDirectory()) {
    throw Error('Expected a private Cargo home and registry without links')
  }
  for (const name of ['cache', 'index']) {
    cpSync(join(source, 'registry', name), join(home, 'registry', name), {
      recursive: true,
      filter(path) {
        const file = lstatSync(path)
        if (!file.isDirectory() && !file.isFile()) throw Error('Only regular files and directories in a Rust cache')
        return true
      },
    })
  }
}

// Parse only the pinned Cargo v4 lock above. A prefilled cache can bypass Cargo's download check.
function verifyArchives(home: string, folder: string) {
  const lock = readFileSync(join(folder, 'Cargo.lock'), 'utf8')
  const entry = /^name = "([\w-]+)"\nversion = "([\w.+-]+)"\nsource = "registry\+https:\/\/github\.com\/rust-lang\/crates\.io-index"\nchecksum = "([0-9a-f]{64})"$/gm
  const expected = new Map([...lock.matchAll(entry)].map(([, name, version, sha]) => [name + '-' + version + '.crate', sha]))
  if (expected.size !== 11) throw Error('Review the Rust wire lock format and dependency count')

  const root = join(home, 'registry', 'cache')
  const registries = readdirSync(root)
  if (registries.length !== 1 || !/^index\.crates\.io-[0-9a-f]+$/.test(registries[0])) throw Error('Expected one crates.io cache')
  const cache = join(root, registries[0])
  const files = readdirSync(cache)
  if (files.some(name => !expected.has(name))) throw Error('Unexpected Rust archive')
  for (const file of files) {
    const sha = createHash('sha256').update(readFileSync(join(cache, file))).digest('hex')
    if (sha !== expected.get(file)) throw Error('Checksum mismatch for ' + file)
  }
  if (files.length !== expected.size) throw Error('Incomplete Rust archive cache')
}

const required = ['original_wire_bytes', 'floating_point_loses_a_revision', 'bounded_variants', 'original_major_spelling_and_unique_fields']

/** Refuse green output if any named comparison disappeared or was ignored. */
export function checkWireReport(output: string) {
  const lines = output.split(/\r?\n/)
  const totals = lines.filter(line => line.startsWith('test result:'))
  const passed = lines.filter(line => /^test .+ \.\.\. ok$/.test(line))
  const counts = /^test result: ok\. (\d+) passed; 0 failed; 0 ignored; 0 measured; 0 filtered out;/
  if (totals.length !== 1 || Number(counts.exec(totals[0])?.[1]) !== passed.length
    || new Set(passed).size !== passed.length || required.some(name => !passed.includes('test ' + name + ' ... ok'))) {
    throw Error('Incomplete Rust wire evidence')
  }
}

/** Prepare only pinned test dependencies. Run the original fixtures in an isolated project, outside the checkout. */
export function checkWire(fetch: boolean, source?: string) {
  const work = mkdtempSync(join(tmpdir(), 'aiur-wire-'))
  const folder = join(work, wireFolder)
  const home = join(work, 'home')
  const env = { PATH: process.env.PATH, HOME: work, CARGO_HOME: home, CARGO_TARGET_DIR: join(work, 'target') }
  const manifest = ['--manifest-path', join(folder, 'Cargo.toml')]
  try {
    checkParents(work)
    const files = [wireFixture, wireFolder + 'reader.rs'].map(path => ({ path, data: readFileSync(path) }))
    stage(folder)
    if (fetch) {
      execFileSync('cargo', ['fetch', '--locked', ...manifest], { cwd: work, env, timeout: 60_000, stdio: 'inherit' })
    } else {
      restore(home, source)
    }

    verifyArchives(home, folder)
    mkdirSync(dirname(join(work, wireFixture)), { recursive: true })
    for (const { path, data } of files) writeFileSync(join(work, path), data)
    const output = execFileSync('cargo', ['test', '--frozen', ...manifest, '--test', 'versions', '--', '--format', 'pretty'], {
      cwd: work, env: { ...env, CARGO_NET_OFFLINE: 'true' }, encoding: 'utf8', stdio: ['ignore', 'pipe', 'inherit'],
    })
    process.stdout.write(output)
    checkWireReport(output)
  } finally {
    rmSync(work, { recursive: true, force: true })
  }
}
