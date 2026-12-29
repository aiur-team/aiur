// The public build uses the same readers and renderers as a local Dashboard.
// Refresh these files from the reviewed V1 revision alongside the plan.
import { pathToFileURL } from 'node:url'

function files(prefix, names, extension = '.ts') {
  return names.split(' ').map(name => 'components/' + prefix + name + extension)
}

export const dashboardSources = [
  'components/dashboard/shell.ts',
  'components/dashboard/src/build.ts',
  ...files('dashboard/src/build-', 'axis board controls dom executor fleet gantt icons layout links list order panel readings shell ticket ticket-chat ticket-reading ticket-views timeline trace usage'),
  ...files('dashboard/styles/', 'build build-executor build-fleet build-fonts build-gantt build-list build-order build-ticket build-timeline build-usage', '.css'),
  ...files('dashboard/examples/build/', 'public-plan public-ticket public-conversation'),
  'components/dashboard/examples/build/public-ticket.css',
  ...files('build-activity-board/src/', 'graph planning selection views'),
  ...files('ticket-details/src/', 'controller detail view'),
  'components/conversation-widget/src/bind.ts',
  ...files('group-build-order/planner/', 'analyzeOrder readOrder'),
  ...files('group-build-order/renderer/', 'review review-graph'),
  'components/group-build-order/styles/review.css',
]

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href)
  console.log(dashboardSources.join('\n'))
