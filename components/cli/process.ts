import { resolveCommand } from './commands.ts'
import { invokeCommand } from './invoke.ts'
import { emitResult } from './output.ts'

type Scope = NonNullable<Parameters<typeof invokeCommand>[0]['scope']>
type Host<S extends Scope> = Parameters<typeof invokeCommand<S>>[0] &
  Pick<Parameters<typeof emitResult>[0], 'stdout' | 'stderr' | 'warnings'>

/**
 * Run one command from a trusted selection. Help reads only the selected declarations.
 * @param host - Pass process.argv.slice(2), stdout, stderr and the same bindings as invokeCommand.
 * Supply read for bounded file or stdin input. Only command replies carry host warnings.
 * @returns The code to assign to process.exitCode. The caller owns stream flushing and exit.
 */
export async function runCli<S extends Scope>(host: Host<S>): Promise<0 | 1 | 2> {
  const { argv, stdout, stderr } = host
  const json = argv.includes('--json')
  try {
    if (!argv.includes('--help')) {
      const reply = await invokeCommand(host)
      return emitResult({ ...reply, stdout, stderr, warnings: host.warnings })
    }

    const start = argv.findIndex(word => word.startsWith('-'))
    const flags = argv.slice(start)
    const valid = flags.every(flag => flag === '--help' || flag === '--json') && new Set(flags).size === flags.length
    const found = valid && resolveCommand({ selected: host.selected, validateOperation: host.validateOperation,
      help: true, words: argv.slice(0, start) })
    if (!found || found.kind !== 'help')
      return emitResult({ json: true, stdout, stderr, status: 2, outcome: { ok: false, code: 'usage' } })
    if (json) return emitResult({ json, stdout, stderr, outcome: { ok: true, value: found.commands } })
    try {
      stdout.write(found.text + '\n')
      return 0
    } catch {
      return 1
    }
  } catch {
    return emitResult({ json, stdout, stderr, outcome: { ok: false, code: 'unavailable' } })
  }
}
