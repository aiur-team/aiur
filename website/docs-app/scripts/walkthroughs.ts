import { strict as assert } from 'node:assert'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import type { Audit } from './audit.ts'

type Step = {
  by: string, title: string, action: string, route?: string,
  aside?: [string, string], back?: number
}
type Example = { name: string, task: string, steps: Step[], record: string }
type Guide = Omit<Example, 'steps'> & {
  steps: (Omit<Step, 'by'> & { owner: string, tool?: string, number: number })[]
}

// Only the authoring files use research IDs. Resolve labels and links against
// the reviewed directory and fail the build on stale or cross-group ownership.
export function walkthroughs(root: string, directory: Audit['directory']) {
  const { rows, groups } = directory
  const tools = new Map(rows.map(row => [row.id, row]))
  const examples: Record<string, Guide> = {}
  for (const family of new Set(groups.map(group => group.family))) {
    const path = resolve(root, 'website/diagrams/walkthroughs', family + '.json')
    const entries: Example[] = JSON.parse(readFileSync(path, 'utf8'))
    for (const entry of entries) {
      const group = groups.find(g => g.name === entry.name)
      assert(group && group.family === family, 'Unknown walkthrough ' + entry.name)
      const { slug, name, members } = group
      assert(!Object.hasOwn(examples, slug), 'Duplicate walkthrough ' + name)
      assert(entry.task.trim() && entry.record.trim() && entry.steps.length, name)
      const steps = entry.steps.map(({ by, ...step }, i) => {
        const tool = tools.get(by)
        if (tool) assert(members.includes(tool.slug), name + ' cannot speak for ' + tool.name)
        else assert(by === 'Caller' || by === 'Host', 'Unknown participant ' + by)
        assert(step.title.trim() && step.action.trim(), name)
        if (step.aside) assert(step.aside.length === 2 && step.aside.every(s => s.trim()), name)
        if (step.back !== undefined) {
          assert(step.aside && Number.isInteger(step.back) && step.back > 0 && step.back <= i,
            name + ' needs an earlier recovery target')
          assert.equal(entry.steps[step.back - 1].by, by, 'Recovery must reach the original owner')
        }
        const owner = group.capability ? (by === 'Host' ? name : 'You')
          : tool?.name ?? (by === 'Host' ? 'Host app' : 'Caller')
        return { ...step, owner, tool: tool?.slug, number: i + 1 }
      })
      assert.deepEqual(new Set(steps.flatMap(s => s.tool ?? [])), new Set(members), name + ' tool coverage')
      examples[slug] = { name, task: entry.task, record: entry.record, steps }
      assert.doesNotMatch(JSON.stringify(examples[slug]), /\b(?:BO|V1)-\d+\b|#\d{3,}|·/, name)
    }
  }
  assert.equal(Object.keys(examples).length, groups.length, 'Missing walkthrough')
  return examples
}
