import './BO-36/case.test.mts'
import './BO-36/list.test.mts'
import './BO-36/preview.test.mts'
export { step } from './BO-36/case.mts'
export { inbox } from './BO-36/list.mts'
export { previewUnread } from './BO-36/preview.mts'

// Sources: docs/research/2026-12-15-aiur-v1-component-review/implementation/components/BO-36.md, integration/REQUEST.md (Project an answer), integration/reviews/27-39.md, methods.json (V1-36-B).
// Domain of one case: Request R at revisions 3 and 4, a person who may answer and an Executor who may not, one panel each, one end of the person's access,
// a second case that the person can take with the same key, a source that goes down and returns, one failed save, one reassignment, restarts, answers that arrive late, and every order.
// Domain of the case list: every set of up to three rows from 10 kinds (one without a revision, one closed, one of a second source,
// one with a claimed origin that nobody proved), two sources that answer or not, four scopes, three page limits.
// Domain of the preview: every list of up to three from 9 items.
export const contract = {
  owner: 'BO-36',
  scope: 'A list of open cases that is built from their owners, one current handler for a case, and a look at unread messages that changes nothing.',
  assumptions: [
    'The owner of a Request (BO-15) supplies its current revision, state and readers in the same step that saves an assignment.',
    'A source says truthfully whether reading it marks a message as read, and what it proves about the first origin of a forwarded case or message is true.',
    'The panel is told at once when access ends. The panel deletes its own copy.',
  ],
  invariants: [
    'One case revision has at most one handler. Winning it is not a right to answer, and taking it never answers.',
    'A case is taken only by someone with access now, at the current open revision, while the owner of the case can be read.',
    'Nobody is told about a case before the assignment is saved. An identical retry returns the first receipt while it is still true.',
    'A case leaves the list only after its owner confirms the answer to that same revision or, for a Request, a newer current revision of the same Request. An owner that is silent, or a case without a full name, adds a gap.',
    'A newer revision is a replacement, not a decision. An answer keeps its reference to the revision it answered and never removes a newer one.',
    'A case is its project, source, object and revision. A copy that another source delivers joins it only with proof of that source. Without proof an open copy adds a gap.',
    'When two copies of a case disagree, each open revision keeps its row, and a gap names the one that is closed elsewhere or older.',
    'Ended access removes row, link and count at once, also in a panel that is only painted again.',
    'Painting again reads no owner. A preview marks nothing as read and wakes nobody.',
    'A forwarded message counts once by its proven origin. Without proof each copy counts. Equal text from two origins counts twice.',
  ],
  progress: 'When the owner can be read, a panel that lost everything shows the open case with its handler after one read, also with no Executor.',
  exclusions: [
    'A source that marks messages as read by reading them. It is left out and shown as a gap.',
    'A panel shows its last read. A newer revision appears at the next read, not by itself.',
    'A handler who lost access keeps the case until an operator gives it to the other one.',
    'The time between the end of access at the source and the notice to the panel (live check).',
    'Damaged history of a Request. This model has none. An open panel keeps the old card with a gap while Request cannot confirm that it was answered or replaced (panel test of #9198). A fresh panel has no old card.',
    'How an open panel joins its old cards with a new read. At V1 383e2f9f it keeps an unanswered old revision beside the newer one, with a conflict and a source gap. #10794 is the separate check of the panel.',
    'Which case matters most (a judgment), the text of a case, the answer itself (BO-15), and chat membership (BO-49).',
  ],
  tickets: {
    'V1-36-A': 'inbox: two copies of R at revision 3 are one row, a silent incident owner adds a gap, and an empty scope is denied.',
    'V1-36-B': 'step take: a person and an Executor race for R. One wins, the retry returns the same receipt, and R has no answer.',
    'V1-36-C': 'previewUnread: a message forwarded into chat counts once, and a source that must mark it as read is a gap.',
    'V1-36-D': 'step list, repaint and restart: a clean panel finds R and its handler again. A revision of R goes away only when its owner confirms its own answer or a newer current revision of R. A replacement is no decision.',
  },
} as const
