import './BO-67/traces.test.mts'
import './BO-67/search.test.mts'
import './BO-67/controls.test.mts'

// MCP Builder. A model of its decisions, not a check of the shipped recipe.
// Sources: components/BO-67.md, reviews V1-67-A to V1-67-C and the V1-67-C row
// of methods.json.
// Domains: 3,645 choices from up to three host operations; 20,808 calls where
// the operation behind a tool, access or the scenes change while a call waits.
export const contract = {
  owner: 'BO-67',
  scope: 'Which operation of an app becomes a tool, and what a call of that tool may reach and return.',
  assumptions: [
    'The host declares the owner, name, version and effect of each operation truthfully. A declared read writes nothing.',
    'The SDK decodes input and output faithfully.',
    'The handler of the host checks access itself when it starts.'
  ],
  invariants: [
    'Only a selected read becomes a tool. Everything else stays absent, not just refused.',
    'A short name that two owners use is ambiguous, and nobody guesses. A write waits for confirmation rules of its owner.',
    'A call runs only if owner, name, version and effect are still the selected ones when the handler starts.',
    'The tool returns what a direct call returns at that moment: the same scenes, the same denial, the same input error.',
    'A call that is refused before dispatch (unknown tool, changed operation, invalid input) starts no handler. A denial comes from the handler itself, which then reads nothing.',
    'The selection is a copy. A host that changes its own object later cannot change what was selected.'
  ],
  progress: 'A selected read that did not change answers every valid call of a member.',
  exclusions: [
    'Whether a tool is useful and well described. A person judges that.',
    'A real SDK, client and handler, and calling the example without Aiur. Those need the two consumers of V1-67-C.',
    'Writes. They are never bound here.'
  ],
  tickets: {
    'V1-67-A': 'plan: one exact read, ambiguous for a shared short name, and nothing for what was not selected.',
    'V1-67-B': 'call: input and access give the same errors as the host, and a changed operation is stopped before its handler.',
    'V1-67-C': 'call against direct: equal results, and an unselected tool is unknown and changes nothing.'
  }
} as const

export * from './BO-67/rules.mts'
