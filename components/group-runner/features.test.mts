// Local stand-in for the other end of the relay. Never start or pay for an agent in CI.
import assert from 'node:assert/strict'
import { spawn, spawnSync } from 'node:child_process'
import { once } from 'node:events'
import test from 'node:test'
import { fileURLToPath } from 'node:url'

const relay = fileURLToPath(new URL('./examples/peer.mts', import.meta.url))
test('Peer handoff needs an explicit choice. A single correct reply uses one Runner turn.', async t => {
  const refusal = spawnSync(process.execPath, [relay], { encoding: 'utf8', timeout: 5000 })
  assert.equal(refusal.status, 2)
  assert.doesNotMatch(refusal.stdout, /AIUR/)
  for (const kind of ['match', 'other task', 'wrong answer', 'invalid', 'no answer', 'too long']) {
    const child = spawn(process.execPath, [relay, '--peer'], { timeout: 8000, env: { PATH: process.env.PATH } })
    t.after(() => { if (child.exitCode === null) child.kill() })
    const closed = once(child, 'close')
    let output = '', error = '', answered = false
    child.stdout.setEncoding('utf8').on('data', (chunk: string) => {
      output += chunk
      const task = output.match(/Add (\d+) and (\d+)\. Reply only with AIUR ([a-f0-9]{16}) <sum>\./)
      if (!task || answered) return
      answered = true
      const answer = 'AIUR ' + task[3] + ' ' + (Number(task[1]) + Number(task[2]))
      const other = (task[3][0] === '0' ? '1' : '0') + task[3].slice(1)
      child.stdin.end(({ 'other task': answer.replace(task[3], other), 'wrong answer': 'AIUR ' + task[3] + ' 0',
        'invalid': 'private invalid reply', 'too long': 'x'.repeat(512),
        'no answer': '' } as Record<string, string>)[kind] ?? (answer + '\n'))
    })
    child.stderr.setEncoding('utf8').on('data', chunk => { error += chunk })
    const [code] = await closed
    assert.equal(answered, true)
    assert.equal(code, kind === 'match' ? 0 : 1)
    assert.doesNotMatch(output + error, /private invalid reply/)
    assert.match(output, kind === 'match' ? /one reply verified/ : /unverified/)
    assert.match(output, /provider recovery unverified/)
  }
})
