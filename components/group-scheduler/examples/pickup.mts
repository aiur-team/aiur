import { lstatSync, mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { createInterface } from 'node:readline'
import { isDeepStrictEqual as same } from 'node:util'
import { assignmentDigest } from '../../work-claims/examples/desk.mts'
import { openCheck, type Expected } from '../../work-claims/examples/peer.mts'
import { openLocalManager } from '../../workspace-manager/examples/local.mts'
import { createReadyHost } from '../../workspace-prewarming/examples/ready.mts'
import { instructions, packetDigest, type Brief } from './team.mts'
import { localTools, pinned, readHost, readInput } from './pickup-host.mts'

type Host = ReturnType<typeof readHost>
const windowMs = 600_000

function readOffer(value: unknown, host: Host, branch: string) {
  if (!value || typeof value !== 'object') return
  const { input, expected } = value as { input: Brief, expected: Expected }
  const check = openCheck(expected, windowMs)
  const { priorGeneration, status, ...fields } = expected
  const { holder, journal, scopes, repoId, base, workKey } = fields
  if (!same(value, { input, expected }) || status !== 'reserved' || holder !== host.holder ||
      journal !== host.journal || repoId !== '1241902373' || !Number.isSafeInteger(input.followUp) ||
      String(input.followUp) !== workKey || input.role !== 'code' || input.base !== base ||
      !same(input.tools, ['read', 'edit', 'test']) || !same(input.languages, ['typescript']) ||
      !Array.isArray(input.paths) || !same([...input.paths].sort(), scopes) ||
      !/^aiur\/[1-9]\d*-[a-z0-9]+(?:-[a-z0-9]+)*$/.test(branch) ||
      !branch.startsWith('aiur/' + workKey + '-') || !input.scope.endsWith(' Branch ' + branch + '.')) return
  const assignment = { ...fields, digest: assignmentDigest(fields) }
  const folder = join(host.state, assignment.digest)
  if (lstatSync(folder, { throwIfNoEntry: false }) || !pinned(host.repo, branch, base)) return
  return { assignment, input, folder, check }
}

async function relay(check: ReturnType<typeof openCheck>) {
  const lines = createInterface({ input: process.stdin })
  const timer = setTimeout(() => lines.close(), windowMs)
  try {
    console.log(JSON.stringify(check.request))
    for await (const line of lines) {
      const result = check.receive(line)
      if (result.kind === 'waiting') continue
      if (result.kind === 'match') return result
      return
    }
  } finally {
    clearTimeout(timer)
    lines.close()
    process.stdin.pause()
  }
}

function save(folder: string, packet: string, assignment: object) {
  mkdirSync(folder, { mode: 0o700 })
  const put = (name: string, data: string) =>
    writeFileSync(join(folder, name), data, { flag: 'wx', mode: 0o600, flush: true })
  put('packet.md', packet)
  put('assignment.json', JSON.stringify(assignment))
}

// A receipt reports agreement with the lead's last observation. Only the lead can acknowledge it.
async function pickup([state, file, branch, writer, ...extra]: string[]) {
  if (!writer || extra.length) return
  const unused = () => !lstatSync(writer, { throwIfNoEntry: false })
  const host = readHost(state, writer)
  if (!unused()) return
  const envelope = readInput(file)
  const offer = readOffer(envelope, host, branch)
  if (!offer) return
  const { check, assignment, folder, input } = offer
  const tools = localTools(host)
  if (!tools.tools()) return
  const match = await relay(check)
  if (!match || match.receipt.digest !== assignment.digest) return
  const { base: revision, op: attempt } = assignment
  const start = Date.now(), steady = performance.now()
  const deadlineMs = start + Math.min(windowMs, match.remainingMs)
  const inTime = () => Date.now() >= start && Date.now() < deadlineMs &&
    performance.now() - steady < deadlineMs - start
  const current = () => inTime() && pinned(host.repo, branch, revision) &&
    same(readInput(file), envelope) && same(readHost(state, writer), host) && inTime()
  if (!current() || !unused()) return
  const packet = instructions(input)
  if (packetDigest(packet) !== assignment.packetDigest || !current() || !unused()) return
  const managed = openLocalManager(state, { deadlineMs, current })
  try {
    const prepare = createReadyHost({ ...tools, managed, current })
    const result = await prepare({
      mode: 'managed', repo: host.repo, path: writer, branch, attempt, revision, deadlineMs,
      ref: 'refs/remotes/origin/' + branch,
    })
    if (result.kind !== 'ready' || result.path !== writer || result.branch !== branch ||
        result.head !== revision || !current()) return
    save(folder, packet, assignment)
    if (current()) return match.receipt
  } finally { managed.close() }
}

if (import.meta.main) {
  const receipt = await pickup(process.argv.slice(2)).catch(() => undefined)
  if (receipt) console.log(JSON.stringify(receipt))
  else {
    console.error('Hold. No receipt. Preserve any checkout and reconcile with the lead.')
    process.exitCode = 2
  }
}
