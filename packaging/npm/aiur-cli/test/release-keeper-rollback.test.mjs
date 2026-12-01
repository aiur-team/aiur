import { expect, test } from 'bun:test'
import { spawnSync } from 'node:child_process'
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

const engine = fileURLToPath(new URL('../libexec/aiur-engine.sh', import.meta.url))
const runtime = process.execPath

test.each([
  ['a booted candidate with no dispatch rolls back', 'rollback'],
  ['an interrupted keeper recovers and rolls back', 'interrupted'],
  ['an idle fleet defers without reserving a window', 'idle'],
  ['a saturated fleet defers without reserving a window', 'saturated'],
  ['a fleet that fills during staging defers without reserving a window', 'late-saturated'],
  ['a fleet that becomes idle keeps validation pending until proof arrives', 'late-idle'],
])('%s', (_, scenario) => {
  const root = mkdtempSync(join(tmpdir(), 'aiur-keeper-rollback-'))
  try {
    const release = join(root, 'release')
    const previous = 'a'.repeat(40)
    mkdirSync(join(release, 'bin'), { recursive: true })
    writeFileSync(join(release, 'bin', 'aiur'), '#!/bin/bash\n')
    chmodSync(join(release, 'bin', 'aiur'), 0o755)
    writeFileSync(join(release, 'AIUR_BUILD_STAMP'), `source_sha=${previous}\n`)
    writeFileSync(join(root, 'alive'), previous + '\n')
    function git(...args) {
      const result = spawnSync('git', ['-C', root, ...args], { encoding: 'utf8' })
      expect(result.status, result.stderr).toBe(0)
      return result.stdout.trim()
    }
    git('init', '-q')
    git('config', 'user.name', 'Release fixture')
    git('config', 'user.email', 'release@example.test')
    writeFileSync(join(root, '.git', 'info', 'exclude'), '*\n')
    git('commit', '--allow-empty', '-qm', 'Candidate')
    const candidate = git('rev-parse', 'HEAD')
    const script = String.raw`
source "$1"
AIUR_RESTART_BUILD_VERIFIES=1
AIUR_RESTART_REPO_ROOT="$TMPDIR"
AIUR_RESTART_BUILD_CMD='
  touch "$TMPDIR/staged"
  printf "source_sha=%s\ndirty=no\n" "$CANDIDATE" >"$AIUR_RESTART_STAGE/AIUR_BUILD_STAMP"
  printf "release_dir=%s\nsource_sha=%s\n" "$AIUR_RESTART_STAGE" "$CANDIDATE" >"$AIUR_RESTART_BUILD_RECEIPT"
'
AIUR_RELEASE_NODE=release-keeper-test
AIUR_BG_STATE_DIR="$TMPDIR/state"
unset AIUR_AGENT_WORKSPACE AIUR_REMOTE_INSTANCE
resolve_release() { :; }
prepare_distribution() { :; }
resolve_control_identity_from_records() { :; }
probe_control_liveness() { test -f "$TMPDIR/alive" && printf up || printf down; }
probe_node_liveness() { probe_control_liveness; }
wait_for_node_name_release() { test ! -f "$TMPDIR/alive"; }
prepare_restart_handoff() {
  AIUR_RESTART_HANDOFF_ID="handoff-$(cat "$TMPDIR/alive")"
}
report_restart_handoff() { :; }
cmd_stop() {
  printf 'stop:%s\n' "$AIUR_RESTART_HANDOFF_ID" >>"$TMPDIR/events"
  rm -f "$TMPDIR/alive"
}
run_control_rpc() {
  case "$1" in
    *'Workflow.load_base'*) printf 'legacy\n{"windows":%s,"proof_timeout_seconds":1}\n' "$WINDOWS" ;;
    *queued_dispatch_demand*)
      case "$OPPORTUNITY" in
        idle) echo 'no dispatchable ticket' ;;
        saturated) echo 'no free agent slot' ;;
        late-saturated)
          if [ -f "$TMPDIR/staged" ]; then echo 'no free agent slot'; else echo ready; fi ;;
        late-idle)
          if [ "$(cat "$TMPDIR/alive")" = "$CANDIDATE" ]; then echo 'no dispatchable ticket'; else echo ready; fi ;;
        *) echo ready ;;
      esac ;;
    *command_request*)
      test "$(cat "$TMPDIR/alive")" = "$PREVIOUS"
      [[ "$1" == *"release-keeper-$CANDIDATE"* ]]
      printf 'decision\n' >>"$TMPDIR/events" ;;
    *) return 1 ;;
  esac
}
dispatch_run() {
  local sha="$(sed -n 's/^source_sha=//p' "$AIUR_RELEASE_DIR/AIUR_BUILD_STAMP")"
  printf 'boot:%s:%s\n' "$sha" "$AIUR_RESTART_HANDOFF_ID" >>"$TMPDIR/events"
  printf '%s\n' "$sha" >"$TMPDIR/alive"
  if [ -n "${'$'}{AIUR_RESTART_ALERT_PATH_CAPTURE:-}" ]; then
    printf '%s\n' "$TMPDIR/ledger" >"$AIUR_RESTART_ALERT_PATH_CAPTURE"
  fi
  # The candidate boots. It never proves any dispatch.
  if [ "$sha" = "$CANDIDATE" ] && [ "$INTERRUPTED" = 1 ]; then
    kill -KILL "$$"
  fi
}
cmd_release_keeper "${'$'}{@:2}"
`
    const beforeSwap = ['idle', 'saturated', 'late-saturated'].includes(scenario)
    const hour = new Date().getUTCHours()
    const run = (cut = false) => spawnSync('bash', ['-c', script, 'keeper-test', engine, ...(beforeSwap ? [] : ['--urgent'])], {
      encoding: 'utf8',
      env: {
        ...process.env, TMPDIR: root, AIUR_RELEASE_DIR: release, AIUR_JS_RUNTIME: runtime,
        PREVIOUS: previous, CANDIDATE: candidate, INTERRUPTED: cut ? '1' : '0',
        OPPORTUNITY: scenario, WINDOWS: JSON.stringify([hour, (hour + 1) % 24]),
      },
      timeout: 15_000,
    })

    if (beforeSwap) {
      const result = run()
      expect(result.status, result.stderr).toBe(0)
      expect(result.stderr).toContain(scenario === 'idle' ? 'no dispatchable ticket' : 'no free agent slot')
      expect(readFileSync(join(root, 'alive'), 'utf8').trim()).toBe(previous)
      expect(existsSync(join(root, '.aiur-release-keeper.json'))).toBe(false)
      expect(existsSync(join(root, 'events'))).toBe(false)
      expect(existsSync(join(root, 'staged'))).toBe(scenario === 'late-saturated')
      return
    }

    if (scenario === 'late-idle') {
      const result = run()
      expect(result.status, result.stderr).toBe(0)
      expect(result.stderr).toContain('validation remains pending')
      const statePath = join(root, '.aiur-release-keeper.json')
      const pending = JSON.parse(readFileSync(statePath, 'utf8'))
      expect(pending.swap.deferredTimeout).toBe(1)
      expect(pending.rejected).toBeUndefined()
      expect(readFileSync(join(root, 'alive'), 'utf8').trim()).toBe(candidate)
      const stillIdle = run()
      expect(stillIdle.status, stillIdle.stderr).toBe(0)
      expect(stillIdle.stderr).toContain('validation remains pending')
      expect(JSON.parse(readFileSync(statePath, 'utf8'))).toEqual(pending)
      writeFileSync(join(root, pending.swap.stage, 'dispatch-proof'), candidate)
      const retry = run()
      expect(retry.status, retry.stderr).toBe(0)
      expect(retry.stderr).toContain('confirmed live dispatch')
      expect(JSON.parse(readFileSync(statePath, 'utf8')).swap).toBeUndefined()
      expect(readFileSync(join(root, 'events'), 'utf8').trim().split('\n')).toEqual([
        `stop:handoff-${previous}`, `boot:${candidate}:handoff-${previous}`,
      ])
      return
    }

    if (scenario === 'interrupted') {
      expect(run(true).signal).toBe('SIGKILL')
      expect(readFileSync(join(release, 'AIUR_BUILD_STAMP'), 'utf8')).toContain(candidate)
    }
    const result = run()
    expect(result.status, result.stderr).toBe(78)
    expect(readFileSync(join(release, 'AIUR_BUILD_STAMP'), 'utf8')).toBe(`source_sha=${previous}\n`)
    const events = [
      `stop:handoff-${previous}`,
      `boot:${candidate}:handoff-${previous}`,
      `stop:handoff-${candidate}`,
      `boot:${previous}:handoff-${candidate}`,
      'decision',
    ]
    expect(readFileSync(join(root, 'events'), 'utf8').trim().split('\n')).toEqual(events)
    if (scenario !== 'interrupted') {
      const alert = JSON.parse(readFileSync(join(root, 'ledger'), 'utf8'))
      expect(alert.name).toBe('system.restart.rollback')
      expect(alert.reason).toContain('dispatch proof')
    }

    const retry = run()
    expect(retry.status, retry.stderr).toBe(0)
    expect(readFileSync(join(root, 'events'), 'utf8').trim().split('\n')).toEqual(events)
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
})
