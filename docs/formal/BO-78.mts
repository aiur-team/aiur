import './BO-78/traces.test.mts'
import './BO-78/search.test.mts'
import './BO-78/controls.test.mts'

// Executor. A model of its decisions, not a check of the shipped guide.
// Sources: components/BO-78.md, reviews V1-78-A to V1-78-C and the V1-78-C row
// of methods.json.
// Domains: 6,912 situations of one child task; all 476 reachable states of two
// children under one ticket, with a listener, a coordinator that closes and
// returns with other rights, a Request with two revisions, and two holds.
export const contract = {
  owner: 'BO-78',
  scope:
    'What a coordinating agent suggests for each child task, and what it may do after it closed, lost its memory or got other rights.',
  assumptions: [
    'Runner, Claims and Request keep the only records, check authority themselves, and say when their answer is incomplete.',
    'Every child has one stable key in its project. A chat or a local list is never such a record.',
    'A listener and a coordinator use the same path to start work.'
  ],
  invariants: [
    'A child outside the grant is denied, and an incomplete record is unknown. Neither leads to a start.',
    'A child that has an attempt, also one without a known outcome, is inspected and never started again.',
    'Every hold is named beside the next step. A pause has its own owner, apart from the question that blocks. Work that is held, finished or claimed by someone else is not delegated.',
    'A decision that only a person may take stays with the person. A replaced question is read again before any answer.',
    'One answer wins for each revision. Everyone else hears why theirs did not count: lost, already theirs, an old question, for a person, or denied.',
    'Without the full right nobody learns whether there is an answer, and nobody can give one.',
    'Resuming removes only the pause. The block ends only after the current question was answered.',
    'Closing or reopening the coordinator starts nothing, stops nothing and widens no right.'
  ],
  progress:
    'A free child inside the grant is delegated once. After a return with any reading right, every attempt and result can be found.',
  exclusions: [
    'How to split work and set priorities. The agent judges that.',
    'Whether the owners really enforce unique attempts and rights (BO-01, BO-03, BO-15).',
    'Money limits across several children, and the briefing itself.'
  ],
  tickets: {
    'V1-78-A': 'advise: inspect a running child, name the owner of a hold, and delegate only free work inside the grant.',
    'V1-78-B': 'advise and step: a lost start is inspected, a human question referred, and a pause ends without the block.',
    'V1-78-C':
      'step: one start for each child, one answer for each revision, and the same results after a return with fewer rights.'
  }
} as const

export * from './BO-78/rules.mts'
