import { readFileSync } from 'node:fs'

// Type-check against the checkout. The browser must exercise the actual installed entry points.
const entries = new Map([
  ['../../src/build-links.ts', '@aiur/dashboard/build-links'],
  ['../../src/build-pause.ts', '@aiur/dashboard/build-pause'],
  ['../../src/build-revision.ts', '@aiur/dashboard/build-revision'],
  ['../../src/build-ticket-chat.ts', '@aiur/dashboard/build-ticket-chat'],
  ['../../src/build-ticket-activity.ts', '@aiur/dashboard/build-ticket-activity'],
  ['../../src/build-ticket-request.ts', '@aiur/dashboard/build-ticket-request'],
  ['../../src/build-fleet.ts', '@aiur/dashboard/build-fleet'],
  ['../../src/build-usage.ts', '@aiur/dashboard/build-usage'],
  ['../../../request/request-widget/card.ts', '@aiur/request-widget/card'],
  ['../../../ticket-details/src/detail.ts', '@aiur/ticket-details/detail'],
  ['../../../conversation-widget/src/bind.ts', '@aiur/conversation-widget/bind'],
  ['../../src/build-gantt.ts', '@aiur/dashboard/build-gantt'],
  ['../../src/build-order.ts', '@aiur/dashboard/build-order'],
  ['../../../group-build-order/renderer/review.ts', '@aiur/group-build-order/review'],
  ['../../src/build-priority.ts', '@aiur/dashboard/build-priority'],
  ['../../src/build-list.ts', '@aiur/dashboard/build-list'],
  ['../../src/build-timeline.ts', '@aiur/dashboard/build-timeline'],
  ['../../src/build.ts', '@aiur/dashboard/build'],
  ['../../src/build-workflow.ts', '@aiur/dashboard/build-workflow'],
  ['../../src/build-ticket.ts', '@aiur/dashboard/build-ticket'],
  ['../../../build-activity-board/src/views.ts', '@aiur/build-activity-board/views'],
  ['../../../ticket-details/src/controller.ts', '@aiur/ticket-details/controller'],
])

export function installedHost(path) {
  return readFileSync(path, 'utf8').replace(/(from |import\()'([.][.][^']+)'/g, (_, prefix, local) => {
    const name = entries.get(local)
    if (!name) throw Error('Unknown browser entry ' + local)
    return prefix + "'" + name + "'"
  })
}
