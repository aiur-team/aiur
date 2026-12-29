// Fixed, harmless workload for linux-consumer.mts. It takes no command, path or network address.
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { readFileSync, writeFileSync } from 'node:fs'

const input = '/input/source.txt'
export const build = (source: string) => source.toUpperCase()
/** The only variable that a member gets. Seeing it proves that a member's environment was really read. */
export const witness = 'AIUR_FIXTURE_MEMBER'
/** Printed once by a complete tree that waits. No build or memory use happens before the release. */
export const blocked = 'blocked'
/** Signals to the supervisor, so that nobody needs to signal a process number from the host. */
export const release = 'SIGHUP', loseParent = 'SIGUSR2'

const child = (role: string, stdout: 'pipe' | 'inherit') => spawn(process.execPath, [import.meta.filename, role],
  { env: { [witness]: 'set' }, stdio: ['pipe', stdout, 'ignore'] })
const released = () => once(process.stdin, 'data')

function refused() {
  try {
    writeFileSync(input, 'changed')
    return false
  } catch { return true }
}

if (import.meta.main) {
  const [role, end] = process.argv.slice(2)
  if (role === 'supervisor') {
    // The first process of the container. When it exits, the kernel ends every other process in there.
    // It outlives the worker on purpose, so that a surviving helper stays visible until the deadline.
    const left = Number(end) - Date.now()
    if (!(left > 0)) process.exit(1)
    setTimeout(() => process.exit(), left)
    const worker = child('worker', 'inherit')
    process.on(release, () => worker.stdin!.write('go'))
    process.on(loseParent, () => worker.kill('SIGKILL'))
  } else if (role === 'worker') {
    const helper = child('helper', 'pipe')
    await once(helper.stdout!, 'data')
    process.stdout.write(blocked + '\n')
    await released()
    helper.stdin!.write('go')
    const [built] = await once(helper.stdout!, 'data')
    const [, signal] = await once(child('greedy', 'inherit'), 'exit')
    process.stdout.write(JSON.stringify({ built: String(built), signal, refused: refused() }) + '\n')
  } else if (role === 'helper') {
    process.stdout.write(blocked)
    await released()
    process.stdout.write(build(readFileSync(input, 'utf8')))
  } else if (role === 'greedy') {
    // Ask for more memory than the whole tree may use. The kernel should end this process and no other.
    writeFileSync('/proc/self/oom_score_adj', '1000')
    const held: Buffer[] = []
    while (held.length < 32) held.push(Buffer.alloc(16 * 1024 * 1024, 1))
    process.exit()
  }
  // Worker and helper stay alive until the host or the deadline stops them.
  setInterval(() => {}, 60_000)
}
