import { readFileSync } from 'node:fs'

// Type-check against the checkout. The browser must exercise the actual installed entry points.
const entries = new Map([
  ['../../src/build-list.ts', '@aiur/dashboard/build-list'],
  ['../../src/build-timeline.ts', '@aiur/dashboard/build-timeline'],
  ['../../src/build.ts', '@aiur/dashboard/build'],
  ['../../src/build-ticket.ts', '@aiur/dashboard/build-ticket'],
  ['../../../build-activity-board/src/views.ts', '@aiur/build-activity-board/views'],
  ['../../../ticket-details/src/controller.ts', '@aiur/ticket-details/controller'],
])

export function installedHost(path) {
  return readFileSync(path, 'utf8').replace(/from '([.][.][^']+)'/g, (_, local) => {
    const name = entries.get(local)
    if (!name) throw Error('Unknown browser entry ' + local)
    return "from '" + name + "'"
  })
}
