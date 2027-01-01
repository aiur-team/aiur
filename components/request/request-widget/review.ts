/** Creator feedback sent together. Empty likes are an explicit empty selection. */
export type Judgment = {
  likes: readonly { id: string, note?: string }[]
  dislikes: readonly { id: string, reason?: string }[]
  primary?: string
  notes?: string
  reviewAgain: boolean
  verdict?: 'approve' | 'revise'
}

type Snapshot = {
  request_id: string, revision: number, question: string, evidenceHash: string, optionsHash: string
  options: readonly string[], blocking: boolean
  review?: { mode: 'single' | 'multiple', cards: readonly { id: string, label: string }[] }
  reviewCommand?: { command_id: string, optionsHash: string, review: Judgment, responder: string, receipt: string }
  command?: unknown
}

const text = (s: unknown) => typeof s === 'string' && !!s.trim()

/**
 * Project the authorized Request into cards for a host to style. Supply one fresh owner read per revision.
 * Missing or unsupported data leaves the host's existing view in charge. A draft is never a saved answer.
 * Render labels, ratings and notes as text. Remove the projection when access changes.
 */
export function reviewCard(row: Snapshot | null | undefined) {
  if (!row) return
  const { request_id, revision, optionsHash, review, reviewCommand } = row
  if (!review || row.command !== undefined || row.blocking !== true || !Array.isArray(row.options) || row.options.length ||
      ![request_id, optionsHash, row.question, row.evidenceHash].every(text) ||
      !Number.isSafeInteger(revision) || revision < 1 ||
      (review.mode !== 'single' && review.mode !== 'multiple') || !Array.isArray(review.cards) || !review.cards.length ||
      review.cards.some(c => !text(c?.id) || !text(c?.label)) ||
      (reviewCommand !== undefined && (!reviewCommand?.review || reviewCommand.optionsHash !== optionsHash ||
        ![reviewCommand.receipt, reviewCommand.command_id, reviewCommand.responder].every(text)))) return

  const saved = reviewCommand?.review
  const ratings = new Map<string, { like: true, note?: string } | { like: false, reason?: string }>()
  if (saved) {
    if (!Array.isArray(saved.likes) || !Array.isArray(saved.dislikes) || typeof saved.reviewAgain !== 'boolean' ||
        (saved.verdict !== undefined && saved.verdict !== 'approve' && saved.verdict !== 'revise') ||
        (saved.verdict === 'approve' && (saved.reviewAgain || !saved.likes.length)) ||
        (review.mode === 'single' && saved.likes.length && saved.primary === undefined) ||
        (saved.notes !== undefined && !text(saved.notes)) ||
        saved.likes.some(r => !text(r?.id) || (r.note !== undefined && !text(r.note))) ||
        saved.dislikes.some(r => !text(r?.id) || (r.reason !== undefined && !text(r.reason)))) return
    for (const { id, note } of saved.likes) ratings.set(id, { like: true, note })
    for (const { id, reason } of saved.dislikes) ratings.set(id, { like: false, reason })
    if (ratings.size !== saved.likes.length + saved.dislikes.length ||
        (saved.primary !== undefined && !ratings.get(saved.primary)?.like)) return
  }
  const ids = new Set(review.cards.map(c => c.id))
  if (ids.size !== review.cards.length || [...ratings.keys()].some(id => !ids.has(id))) return
  const cards = review.cards.map(({ id, label }) => ({
    id, label, primary: id === saved?.primary, rating: ratings.get(id),
  }))
  // Ratings alone approve nothing. Single mode keeps the other likes as a shortlist.
  const approvedIds = saved?.verdict !== 'approve' ? undefined :
    cards.filter(({ primary, rating }) => rating?.like && (primary || review.mode === 'multiple')).map(({ id }) => id)
  return {
    request_id, revision, question: row.question, evidenceHash: row.evidenceHash, mode: review.mode, cards,
    /**
     * The options that the saved answer approves, in card order and never empty. Undefined without an explicit approval.
     * It counts for this revision only and opens no gate. Who answered is not checked here, so the host checks `answer.responder`.
     */
    approvedIds,
    answer: structuredClone(reviewCommand),
    /** Pass only to the host's authorized Request writer. It checks the whole answer and the current grant. */
    submission: saved ? undefined : (key: string, judgment: Judgment) =>
      structuredClone({ request_id, revision, optionsHash, key, review: judgment }),
  }
}
