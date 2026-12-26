import { test } from 'node:test'

test('intentional nested failure for #9464', () => {
  throw new Error('The component step should detect this test. Remove the probe before merge.')
})
