// One manually relayed, text-only round trip to an already authorized peer.
// No account access, process launch, tools, project data or durable transcript.
// The Provider below describes the local relay. It cannot attest the peer's
// identity, tools, costs, isolation or durable provider recovery.
import { createHash, randomBytes, randomInt } from 'node:crypto'
import { DatabaseSync } from 'node:sqlite'
import { reserveAttempt } from '../src/attempt.ts'
import { openSession, type Saved } from '../src/session.ts'

async function readLine(remainingMs: number) {
  let text = ''
  const timer = setTimeout(() => process.stdin.destroy(), remainingMs)
  try {
    for await (const part of process.stdin) {
      if (part.length + text.length > 80) return ''
      text += part.toString('utf8')
      if (text.includes('\n')) break
    }
    return text.replace(/\r?\n$/, '')
  } finally {
    clearTimeout(timer)
    process.stdin.destroy()
  }
}

async function exercise() {
  const key = randomBytes(8).toString('hex'), a = randomInt(10, 100), b = randomInt(10, 100)
  const prompt = 'No tools. Add ' + a + ' and ' + b + '. Reply only with AIUR ' + key + ' <sum>.'
  const db = new DatabaseSync(':memory:')
  const deadlineMs = Date.now() + 180_000
  const digest = createHash('sha256').update(prompt).digest('hex')
  const intent = { key, intentDigest: digest }
  const slot = reserveAttempt(intent, db)
  if (typeof slot === 'string') return false
  const { attempt } = slot
  const payload = { inputHash: digest, revision: 'arithmetic-v1', deadlineMs, limitRef: 'one-line' }
  const first = reserveAttempt(intent, db, { attempt, payload })
  const replay = reserveAttempt(intent, db, { attempt, payload })
  db.close()
  if (typeof first === 'string' || !first.admitted || typeof replay === 'string' || replay.admitted !== false) return false

  const binding = { attempt, route: 'stdin', role: 'relay', account: 'local', model: 'text-relay' }
  let state: Saved | undefined
  const session = await openSession({
    binding, revision: payload.revision, step: 'sum', progressIntervalMs: 0,
    required: [], optional: [], maxGuideBytes: 0, hosted: false, tools: { required: [], permitted: [] },
    limits: { turns: 1, callsPerTurn: 0, deadlineMs, spendCap: 'no paid calls by this relay' },
  }, {
    async open() { return key },
    async find() { return null },
    async restrict(session) {
      return { session, role: binding.role, model: binding.model, revision: payload.revision, tools: [], callsPerTurn: 0 }
    },
    async receipts() { return [] },
    async deliver() { throw Error('No payloads') },
    async turn(_, input) {
      console.log(input.prompt)
      return { output: await readLine(input.remainingMs) }
    },
  }, {
    transact(_, decide) {
      const { result, save } = decide(state)
      if (save) state = save
      return result
    },
  }, Date.now)
  if (session.kind !== 'ready') return false
  const result = await session.turn(prompt)
  return result.kind === 'done' && 'output' in result && Date.now() < deadlineMs &&
    result.output === 'AIUR ' + key + ' ' + (a + b)
}

if (process.argv.length !== 3 || process.argv[2] !== '--peer') {
  console.error('Pass --peer to send the printed line to an authorized peer and paste its reply within 3 minutes.')
  process.exitCode = 2
} else {
  const ok = await exercise().catch(() => false)
  console.log((ok ? 'one reply verified' : 'reply unverified') + ' · peer identity and provider recovery unverified')
  if (!ok) process.exitCode = 1
}
