import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import type { Selection, validateOperation } from '../src/declaration.ts'

// This file stands in for somebody else's program. It is copied into an empty project
// and uses only what is installed there. The type import above is erased at run time.
type Validate = typeof validateOperation
type Fields = Record<string, any>
export type Operation = Selection & {
  package: string, help: string, fields: { name: string, type: string, required: boolean }[]
  // Names each bad form field. Nothing is submitted.
  check(form: Fields): string[]
}
export type Refused = { package: string, refused: string }
export type Read = { operations: Operation[], refused: Refused[], readWire(wire: string, declaration: Fields): Fields }

const contracts = '@aiur/shared-contracts'

// Ask the installed validator about one value instead of writing a second validator.
function accepts(validate: Validate, declaration: Fields, inputSchema: unknown, input: unknown) {
  const found = validate({ ...declaration, cli: undefined, inputSchema, errorCodes: ['probe'], examples: [{ input, error: 'probe' }] })
  return typeof found !== 'string' && !('invalid' in found)
}

export async function readOutsidePackage(project: string, packages: readonly string[]): Promise<Read> {
  const require = createRequire(join(project, 'package.json'))
  const { validateOperation: validate } = await import(pathToFileURL(require.resolve(contracts)).href) as { validateOperation: Validate }
  const operations: Operation[] = [], refused: Refused[] = []

  for (const name of packages) {
    // The data entry only. The package's own code is never resolved or imported.
    let data: Fields
    try { data = JSON.parse(readFileSync(require.resolve(name + '/operation.json'), 'utf8')) } catch {
      refused.push({ package: name, refused: 'unavailable' })
      continue
    }
    const found = validate(data, operations)
    if (typeof found === 'string' || 'invalid' in found) {
      refused.push({ package: name, refused: typeof found === 'string' ? found : 'invalid ' + found.invalid })
      continue
    }
    const { properties = {}, required = [] } = data.inputSchema as Fields
    const fields = [...new Set([...Object.keys(properties), ...required])].map(field =>
      ({ name: field, type: String(properties[field]?.type ?? 'any'), required: required.includes(field) }))
    const title = found.cliPath ? [data.cli.help, 'Usage: aiur ' + found.cliPath.join(' '), 'Example: ' + data.cli.example] : [found.id + ' (library only)']
    operations.push({
      ...found, package: name, fields,
      help: [...title, ...fields.map(field => '  ' + field.name + ' <' + field.type + '>' + (field.required ? ' required' : ''))].join('\n'),
      check(form) {
        const bad = fields.flatMap(({ name: field, required: needed }) => {
          if (!Object.hasOwn(form, field)) return needed ? [field + ' is missing'] : []
          return !properties[field] || accepts(validate, data, properties[field], form[field]) ? [] : [field + ' is invalid']
        })
        return bad.length || accepts(validate, data, data.inputSchema, form) ? bad : ['form is invalid']
      },
    })
  }

  // Check the major before looking at the outcome.
  function readWire(wire: string, declaration: Fields): Fields {
    let message: Fields
    try { message = JSON.parse(wire) } catch { return { reject: 'invalid' } }
    if (!Number.isSafeInteger(message?.major)) return { reject: 'invalid' }
    if (validate({ ...declaration, major: message.major }) === 'unsupportedMajor') return { reject: 'unsupportedMajor' }
    const { result, error } = message
    if ((result === undefined) === (error === undefined)) return { reject: 'invalid' }
    if (error !== undefined) return declaration.errorCodes.includes(error?.code) ? { error: { code: error.code } } : { reject: 'invalid' }
    return accepts(validate, declaration, declaration.resultSchema, result) ? { result } : { reject: 'invalid' }
  }
  return { operations, refused, readWire }
}
