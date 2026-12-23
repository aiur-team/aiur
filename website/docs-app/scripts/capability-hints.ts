// Short task labels for guides where the reader has more than one way to start.
export const capabilityHints: Record<string, string> = {
  'agent-runner': 'Run one task within limits',
  'provider-adapters': 'Connect a model provider',
  'agent-roles': 'Check tools and instructions',

  'experiment-manager': 'Plan a fair comparison',
  'direct-agent-benchmark': 'Compare Aiur with direct runs',
  'voice-comparison': 'Record voice clip ratings',
  'experiment-viewer': 'Review every trial',

  'tracker-interface': 'Follow issues through renames',
  'github-tracker': 'Read GitHub issues',
  'linear-tracker': 'Read Linear issues',

  'request-intake': 'Identify missing requirements',
  'related-work-search': 'Find related tickets',
  'work-overlap-check': 'Spot conflicts with active work',
  'ticket-consolidation': 'Plan a ticket merge',

  'ticket-rules': 'Show the next allowed step',
  'ticket-reconciler': 'Manage pauses and blockers',
  'ticket-worker': 'Start an eligible ticket',

  'dependency-checks': 'Flag forbidden imports and cycles',
  'duplication-and-growth': 'Spot copies and code growth',

  'request-service': 'Ask for a decision',
  'request-widget': 'Review and confirm a Command',

  'event-listeners': 'Match events to actions',
  'scheduled-jobs': 'Preview the next run',

  'workflow-engine': 'Preview steps and requirements',
  'workflow-packs': 'Choose a reusable workflow',
  'waits-and-recovery': 'Resume an unfinished step',

  'token-usage': 'Count tokens by ticket',
  'cost-attribution': 'Estimate costs by project',

  'quota-monitor': 'Check remaining quota and resets',
  'capacity-forecast': 'Estimate when quota runs out',

  'provider-selection': 'Register and rank approved model and account pairs',
  'provider-health': 'Check provider availability',

  'build-queue': 'Preview queue changes',
  'shared-priorities': 'Sync priorities across machines',

  'scheduler': 'Pick the next eligible task',
  'work-placement': 'Compare available machines',

  'run-and-host-telemetry': 'Record runs and machine load',
  'telemetry-import': 'Import saved run logs',

  'delivery-analytics': 'Measure time to verified delivery',
  'run-efficiency': 'Read waits and retries',
  'capacity-history': 'Read machine slot history',
  'daily-digest': 'Read a daily summary',

  'machine-gateway': 'Inspect a machine or cloud connection',
  'machine-directory': 'List registered machines',
  'gateway-permissions': 'Check allowed actions',
  'gateway-control': 'Send an approved action',

  'build-order': 'Find parallel tasks and blockers',
  'build-order-renderer': 'Explore the dependency graph',

  'agent-skills': 'Preview skill files',
  'skill-sync': 'Apply approved skill updates',

  'skill-directory': 'Find a skill by task',
  'workflow-audit': 'Compare skills with existing tools',

  'khala-backend': 'Join a shared channel',
  'khala-frontend': 'Embed a chat thread',

  'consumer-tests': 'Check a clean install',
  'behavior-comparison': 'Compare behavior across clients',
  'fleet-verification': 'Verify behavior across machines'
}
