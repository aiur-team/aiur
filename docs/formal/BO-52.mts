import './BO-52/traces.test.mts'
import './BO-52/search.test.mts'
import './BO-52/controls.test.mts'

// Terminal View. A model of its decisions, not a check of the shipped guide.
// Sources: components/BO-52.md, reviews V1-52-A to V1-52-C and the V1-52-B row
// of methods.json.
// Domains: 625 searches in saved plans; 24 ways to open a file; 1,161 panes; all
// 186 reachable states of one reader who looks at a worker, while the worker sleeps,
// is replaced under the same number, the connection drops, and one Command loses
// its reply.
export const contract = {
  owner: 'BO-52',
  scope: 'Which saved row a reader sees, when a live pane may be shown, and that looking never changes the work.',
  assumptions: [
    'The terminal tool reports host, account, project, session, pane, worker and access mode truthfully, and enforces a read-only view.',
    'The status of a worker can be read without the viewer.',
    'A Command has one key, saved before it is sent, and its owner keeps one receipt (BO-15).'
  ],
  invariants: [
    'A saved plan opens without a terminal manager, an agent or a network. The file is opened before the pager starts, so a pager that always succeeds hides nothing.',
    'A ticket is found by its full name. The same number in another repository is another ticket.',
    'A new live view opens only if exactly one pane matches in every part, its worker is awake, and the view is read-only. If the worker falls asleep later, the open view may stay. It wakes nobody, and a new look is refused.',
    'Looking, leaving and losing the connection never start, wake, stop or type into a worker.',
    'The marked row survives everything that happens to the live view. It belongs to one account, is hidden from every other, and is shown only while that account may read the plan.',
    'A lost Command is looked up with its key by the same account, and never sent again.'
  ],
  progress:
    'A readable plan with a viewer always opens. A single awake read-only pane can be shown and left again as often as wanted.',
  exclusions: [
    'Which ticket is worth looking at. The reader decides.',
    'Real pagers, terminals and keys. Those need an isolated terminal.',
    'Creating sessions (BO-65) and the content of the plan (BO-40).'
  ],
  tickets: {
    'V1-52-A': 'open and find: the file first, then the pager, and only the full name matches.',
    'V1-52-B': 'attach and step: one exact awake read-only pane, and leaving it changes no worker.',
    'V1-52-C': 'step: one Command after a lost reply, not for another account, and back to the marked row.'
  }
} as const

export * from './BO-52/rules.mts'
