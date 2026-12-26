import './BO-19/plan.test.mts'
import './BO-19/run.test.mts'
export { checkpoint, definition, plan, type Finding, type Step } from './BO-19/plan.mts'
export { start, step, type Action, type State } from './BO-19/run.mts'

// Sources: docs/research/2026-12-15-aiur-v1-component-review/implementation/components/BO-19.md, integration/reviews/14-26.md, integration/methods.json (V1-19-B),
// integration/HANDOFFS.md, integration/LANDING.md, probe GRAPHS.md, components/group-workflow/graph.ts and instance.ts.
// Domain of the run: steps A and B, then C, in four groups. Holds come and go at any moment, and each start has a deadline that can pass at any moment.
// "race": two hosts, one retry. "input": one host, one retry, the input changes once, so at most three attempts. "repeat": one host, two retries, two kinds of
// failure. "gate": B has passed once and passes again after a change of its input, and two Requests, two holds, the export, A and the start of C come in every order.
// Graphs: all 512 ways to connect three steps, each with 8 sets of finished steps. Checkpoints: lists of up to three rows from 2 projects, 2 owners
// and 4 states of the next window.
export const contract = {
  owner: 'BO-19',
  scope: 'One saved run of three steps: who may start which attempt, what a result releases, and what survives a restart.',
  assumptions: [
    'One store commits the version, the retry debit and the new attempt together, and refuses a commit against an older version.',
    'BO-01 asks this store again in the step that starts a worker, and authenticates each terminal outcome of one exact attempt.',
    'A failure is marked as worth a retry or final, with a digest of what failed. BO-01 says "not started" only as the answer to a question of now, and starts one key at most once.',
    'BO-15 proves who answered a Request. An answer names the exact output that the person saw.',
  ],
  invariants: [
    'Nothing starts after a stop, after its own deadline or during a hold, also when the request was sent before. A late worker never uses replaced input.',
    'One check of the holds covers the first start, a retry and a second offer. A held retry is not charged.',
    'An attempt that surely never started is offered again under its own key and without a charge, but never after its deadline. Its late result still counts.',
    'A new attempt of the same work starts only after its last attempt really failed in a way worth a retry, or was cancelled with a saved plan to restart it.',
    'The same failure of the same input a second time ends the work, also when retries are left.',
    'All hosts together never use more than the permitted retries, also after a restart or a changed input.',
    'Two attempts of one step never run at the same time.',
    'A result counts only for its own attempt. A result for replaced input releases nothing.',
    'C starts once, when A and the current B are verified, both Requests were approved by a person for that exact output, its export exists and both holds are gone.',
    'All of this is checked again when C arrives.',
    'Verified work is never repeated.',
    'A plan with a loop, an unknown step, a missing name or a self review starts nothing.',
    'A repeated finding has one owner in its project. Without the next window its check stays open.',
  ],
  progress: 'If B fails once in a way worth a retry and then passes, a restarted host reaches C with one approval of each Request. A lost start, or one that is overdue and never started, needs BO-01 or a person.',
  exclusions: [
    'How a store compares versions, how a provider finds an attempt, and real stop evidence (caller test with BO-01).',
    'A change of input after C started. The step that opens the PR checks its approval again (BO-09, BO-10).',
    'When a reviewer may start another round. It needs findings, posts and heads of a live PR (V1-19-B caller test).',
    'Whether two steps could overlap, whether a step is useful, and the money that an attempt costs (BO-25).',
    'A start of C whose reply is lost. It stays sent, and BO-01 looks it up like an attempt of B. A does not fail here.',
    'Whether a reviewer uses another model family than the writer. The merged plan checks this from the names it gets. It also accepts a review of earlier work that is not a direct need.',
    'The kind, instructions and retries of a step in plan. The merged plan refuses a step without them.',
  ],
  tickets: {
    'V1-19-A': 'plan and definition: the first steps of a graph, or the reason why nothing starts. A changed reviewer changes the definition. The written order does not.',
    'V1-19-B': 'step with read, resume, arrive, lookup and receipt: two hosts race, and one attempt and one debit result. A timeout spends nothing, and every start passes the holds.',
    'V1-19-C': 'checkpoint: one owner for each finding of a project. Missing evidence stays open and is neither fixed nor failed.',
    'V1-19-D': 'step with release and arriveC: an old approval, one of two Requests, one of two holds or a missing export keep C waiting. A and B are not repeated.',
  },
} as const
