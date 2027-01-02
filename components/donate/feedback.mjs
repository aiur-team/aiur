import { repo, requireThat } from './plan.mjs'

const positive = n => Number.isSafeInteger(n) && n > 0
const sha = s => typeof s === 'string' && /^[a-f0-9]{40}$/.test(s)
const reviews = ['CHANGES_REQUESTED','COMMENTED','APPROVED','DISMISSED']

// Only fixed paths enter the API. Never echo an error containing GitHub content.
async function read(get, path) {
  try { return await get(path) } catch { throw Error('Review unavailable. Check GitHub.') }
}

async function page(get, path) {
  const rows = await read(get, path + '?per_page=100')
  requireThat(Array.isArray(rows) && rows.length < 100 && rows.every(r => positive(r?.id)) &&
    new Set(rows.map(r=>r.id)).size === rows.length, 'Incomplete review history. Check GitHub.')
  return rows
}

/**
 * Read owner review state for the donor’s draft at the expected head. This gives no permission to work on it.
 * @param base - The newest V1 commit. It is not compared with the PR, whose recorded base can be older.
 * @returns Owner feedback references, advisory counts and the base that GitHub recorded, with all comment text omitted.
 */
export async function feedback(task, user, get, prNumber, head, base) {
  requireThat(positive(task?.issue) && positive(user?.id) && positive(prNumber) && sha(head) && sha(base) &&
    head !== base, 'Check the issue, donor account and PR revision.')
  const path = 'pulls/'+prNumber
  const url = 'https://github.com/'+repo+'/pull/'+prNumber
  async function inspect() {
    const pr = await read(get,path)
    const fork = pr?.head?.repo
    requireThat(pr?.number === prNumber && pr.state === 'open' && pr.merged === false && pr.auto_merge === null &&
      pr.base?.repo?.id === 1241902373 && pr.base.repo.full_name === repo && pr.base.ref === 'v1' &&
      // GitHub keeps this value when V1 moves.
      sha(pr.base.sha) && pr.base.sha !== head &&
      pr.user?.type === 'User' && pr.user.id === user.id && pr.head?.ref === 'donate/'+task.issue && pr.head.sha === head &&
      fork?.fork === true && positive(fork.id) && fork.id !== pr.base.repo.id &&
      fork.owner?.type === 'User' && fork.owner.id === user.id && (!pr.head.user || pr.head.user.id === user.id),
      'Use your open donor fork PR to v1 at this exact head with auto-merge off.')
    return pr
  }

  const before = await inspect()
  const formal = await page(get, path+'/reviews')
  const inline = await page(get, path+'/comments')
  const notes = await page(get, 'issues/'+prNumber+'/comments')
  const after = await inspect()
  requireThat(before.head.repo.id === after.head.repo.id && before.base.sha === after.base.sha && before.updated_at === after.updated_at &&
    [before,after].every(p=>p.comments === notes.length && p.review_comments === inline.length),
    'Review changed or incomplete. Check again.')

  const owner = {review:null,inline:[],notes:[],unbound:[]}
  const advisory = {contributor:0,other:0}
  function fromOwner(row) {
    const person = row.user?.type === 'User' && positive(row.user.id) && !row.performed_via_github_app
    if (person && row.user.id === 1020682) return true
    if (person && ['CONTRIBUTOR','COLLABORATOR','MEMBER','OWNER'].includes(row.author_association)) advisory.contributor++
    else advisory.other++
    return false
  }
  let state = 'NONE'
  // GitHub lists reviews in chronological order. A dismissal supersedes an earlier decision.
  for (const row of formal) {
    if (row.state === 'PENDING' || !fromOwner(row) || row.commit_id !== head) continue
    requireThat(reviews.includes(row.state), 'Unknown owner review state. Check GitHub.')
    state = row.state
    owner.review = {id:row.id,url:url+'#pullrequestreview-'+row.id}
  }
  for (const rows of [inline, notes]) {
    for (const row of rows) {
      if (!fromOwner(row)) continue
      const updated = typeof row.updated_at === 'string' && Date.parse(row.updated_at)
      requireThat(Number.isFinite(updated), 'Missing comment timestamp. Check GitHub.')
      const current = row.commit_id === head && (!row.original_commit_id || row.original_commit_id === head)
      const target = rows === notes ? owner.notes : current ? owner.inline : owner.unbound
      const anchor = rows === notes ? '#issuecomment-' : '#discussion_r'
      target.push({id:row.id,updatedAt:new Date(updated).toISOString(),url:url+anchor+row.id})
    }
  }
  return {state,head,base:before.base.sha,url,owner,advisory}
}
