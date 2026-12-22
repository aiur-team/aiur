import assert from 'node:assert/strict'
import { readdirSync, readFileSync } from 'node:fs'
import { resolve } from 'node:path'

// Notes explain a few fields. The callable shape and failure variants always
// come from the V1 operation sketch. Check every displayed field against it.
type Field = [name: string, type: string, help: string]
type Call = { name: string, summary: string, inputs: Field[], outputs: Field[] }
type Reference = { id: string, calls: Call[] }

function checkFields(label: string, part: string, fields: Field[], output: boolean) {
  assert(fields.length > 0 && fields.length <= (output ? 3 : 4), label)
  assert.equal(new Set(fields.map(f => f[0])).size, fields.length, label)
  const source = part.replace(/\s/g, '')
  for (const [key, type, help] of fields) {
    const field = label + ' ' + key
    assert(/^\w+(?:\?|\([\w:]*\))?$/.test(key), field)
    assert(help && help.length <= 80 && !/[<>;\n·]/.test(help), field)
    assert(typeof type === 'string' && type.trim(), field + ' missing type')
    if (output && key === 'result') {
      assert(source.includes(type.replace(/\s/g, '')), field)
      continue
    }
    const name = key.replace(/[()?]/g, '\\$&')
    const literal = type.replace(/\s/g, '').replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
    assert(new RegExp('\\b' + name + ':' + literal + '(?=[,})])').test(source), field + ' type changed')
  }
}

export function signatureNotes(root: string, ids: Iterable<string>) {
  const dir = resolve(root, 'website/docs-app/components/signatures')
  const notes: Reference[] = readdirSync(dir).filter(file => file.endsWith('.json')).flatMap(file =>
    JSON.parse(readFileSync(resolve(dir, file), 'utf8')))
  const index = new Map(notes.map(r => [r.id, r.calls]))
  assert.deepEqual(new Set(index.keys()), new Set(ids), 'Signature notes must match the component guides')
  assert.equal(index.size, notes.length, 'Repeated signature guide')

  return (id: string, contract: string) => {
    const calls = index.get(id)
    assert(calls && calls.length >= 1 && calls.length <= (id === 'BO-24' ? 3 : 2), id + ' needs a short reference')
    assert.equal(new Set(calls.map(c => c.name)).size, calls.length, id)
    return calls.map(({ name, summary, inputs, outputs }) => {
      const label = id + ' ' + name
      assert(summary && summary.length <= 98 && !/[<>;\n·]/.test(summary), label)
      // Contracts are sentences, each containing a single sketch or a design note.
      const signature = contract.split('. ').map(s => s.replace(/\.$/, '')).find(s =>
        s.startsWith(name + '(') || s.startsWith(name + '<') || s.startsWith(name + ' accepts '))
      assert(signature, label + ' missing from the V1 sketch')
      const parts = signature.split(/ -> | and reports /)
      assert.equal(parts.length, 2, label)
      // Catch missing sentence breaks between the return type and the design notes.
      assert.doesNotMatch(parts[1], /\b[A-Za-z]+\s+[A-Za-z]+\s+[A-Za-z]+\b/, label + ' includes prose in its result')
      checkFields(label, parts[0], inputs, false)
      checkFields(label, parts[1], outputs, true)
      const anchor = 'signature-' + name.replace(/^\//, '').replaceAll(' ', '-')
      return { name, anchor, summary, signature, inputs, outputs }
    })
  }
}
