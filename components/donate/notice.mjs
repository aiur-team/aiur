import { familyOf } from './models.mjs'

// A courtesy between people. Public comment data is never a grant, lease or command.
const prefix = 'I’m starting this Donate task with '
const recentFor = 15*60_000
/** Format a public courtesy note containing only the selected model ID. */
export function notice(model) {
  if (!familyOf(model)) throw Error('Use a verified release ID.')
  return prefix + '`' + model + '`.'
}

/**
 * Find recent start notes without assigning or reserving the issue.
 * @returns Comment IDs, or undefined when the bounded read is inconclusive.
 */
export async function recentStarts(task, get, now) {
  const since = new Date((now ?? Date.now())-recentFor).toISOString()
  try {
    const page = await get('issues/'+task.issue+'/comments?per_page=100&since='+encodeURIComponent(since))
    if (!Array.isArray(page) || page.length >= 100) return
    // A second donor can post while the request is in flight.
    const observed = now ?? Date.now()
    return page.filter(c => {
      const at = Date.parse(c.created_at)
      const model = typeof c.body==='string' && c.body.slice(prefix.length+1,-2)
      return Number.isSafeInteger(c.id) && at > observed-recentFor && at <= observed &&
        familyOf(model) && c.body === notice(model)
    }).map(c=>c.id)
  } catch {
    return // Unavailable courtesy history must not block an otherwise eligible issue.
  }
}

/**
 * Attempt one public start note and check for competing starts.
 * @returns A status message. Reconcile an unconfirmed post before another attempt.
 */
export async function announce(task, user, get, post, model) {
  const body = notice(model)
  let result
  try { result = await post('issues/'+task.issue+'/comments', body) } catch {}
  if (result?.user?.id !== user.id || result?.body !== body || !Number.isSafeInteger(result.id))
    return 'Comment unconfirmed. Check the issue. Do not repost automatically.'
  const active = await recentStarts(task,get)
  if (active?.some(id=>id<result.id)) return 'Another start appeared. Prefer a different issue to avoid duplicate work.'
  return 'Posted a public start comment with the model version.'
}
