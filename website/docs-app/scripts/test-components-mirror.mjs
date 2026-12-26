import assert from 'node:assert/strict'
import test from 'node:test'
import { mirrorCheck } from '../../scripts/mirror-links.mjs'

const check = mirrorCheck(['V1.md', 'docs/a/guide.md', 'docs/b/example.md'])

test('mirrored guides may link to other snapshot inputs or directly to V1', () => {
  check('docs/a/guide.md', [
    '[plan](../../V1.md#read)', '[folder](../b/)', '![image](../b/example.md)',
    '[policy](https://github.com/aiur-team/aiur/blob/v1/SECURITY.md)', '[here](#top)'
  ].join('\n'))
})

test('a same-named legacy file cannot satisfy a missing V1 target', () => {
  for (const text of [
    '[policy](../../SECURITY.md)', '[guide]: ../b/missing.md',
    '[target](../b/%2e%2e/absent.md#overview)', '<img src="../b/missing.svg">'
  ]) assert.throws(() => check('docs/a/guide.md', text), /docs\/a\/guide.md links outside the V1 snapshot/)
})
