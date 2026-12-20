// Research consumer. Append to Dafny 4.11.0's generated Transfer.js in scratch.
const assert = require('node:assert/strict')
const Decimal = require('bignumber.js')
let cases = 0
function check(src, dst, count, capacity) {
  const args = [src, dst, count, capacity]
  assert(args.every(n => typeof n === 'bigint' && n >= 0n) && dst <= capacity)
  const [ok, left, right] = _module.__default.Transfer(...args.map(n => new Decimal(String(n))))
  const fits = count > 0n && count <= src && dst + count <= capacity
  const sent = fits ? count : 0n
  assert.deepEqual([ok, left.toFixed(), right.toFixed()],
    [fits, String(src - sent), String(dst + sent)], args.join(','))
  cases++
}
for (let cap = 0n; cap <= 8n; cap++)
  for (let dst = 0n; dst <= cap; dst++)
    for (let src = 0n; src <= 8n; src++)
      for (let n = 0n; n <= 9n; n++) check(src, dst, n, cap)
check(9007199254740993n, 0n, 9007199254740993n, 9007199254740993n)
assert.throws(() => check(1n, 2n, 0n, 1n), assert.AssertionError)
assert.throws(() => check(2n, 0n, -1n, 2n), assert.AssertionError)
console.log(cases, 'valid comparisons. Invalid destination and negative count rejected by caller.')
