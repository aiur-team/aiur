import assert from 'node:assert/strict'

/** Read the case count of a passing Verify result, never that of a deliberately broken comparison. */
export function comparedCases(lines: string[], line: number) {
  const body = lines.slice(line).join('\n').split('\ntest(')[0]
  const passed = [...body.matchAll(/^  assert\.equal\((\w+)\.status, 'passed'[,)]/gm)]
  if (passed.length) {
    assert.equal(passed.length, 1)
    const result = passed[0][1]
    assert.ok(body.includes('const ' + result + ' = inspect(plan, [checkTable('))
    const counts = [...body.matchAll(/^  assert\.equal\((\w+)\.checked, (\d+)\)$/gm)]
      .filter(m => m[1] === result)
    assert.equal(counts.length, 1)
    return Number(counts[0][2])
  }

  // The Setup handoff tests the full plan directly. A prior attempt has a smaller table.
  assert.ok(body.includes('const current = checkTable(table, evaluate)'))
  assert.ok(body.includes("assert.equal(inspect(plan, [current]).status, 'passed')"))
  const plan = lines.join('\n').match(/^const plan: Plan = \{\n([\s\S]*?)^\}$/m)
  assert.ok(plan)
  const counts = [...plan[1].matchAll(/\bcases: (\d+),/g)]
  assert.equal(counts.length, 1)
  return Number(counts[0][1])
}
