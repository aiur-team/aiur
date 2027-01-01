import { existsSync, mkdirSync, readFileSync, renameSync, rmdirSync, writeFileSync } from 'node:fs'
import { formatRequest, formatReturn, names, operationFor, ownPickup, prepare } from './pickup.ts'
import { eligible, free, requireThat, units } from './plan.mjs'
import { readOrderPage } from './queue.ts'

const post = '--post'

/**
 * The donor's side of a shared pickup. Each public line needs the explicit --post flag.
 * @param io - The calling helper's checkout, GitHub reader and single comment writer.
 */
export function pickups({ git, get, send, user }) {
  const file = git('rev-parse','--path-format=absolute','--git-path','aiur-donate-pickup.json')
  const load = () => existsSync(file) ? JSON.parse(readFileSync(file,'utf8')) : undefined
  function replace(value) {
    writeFileSync(file + '.next', JSON.stringify(value), { mode:0o600, flush:true })
    renameSync(file + '.next', file)
  }
  /** Two commands in one checkout could each save a different secret. Let only one of them run. */
  const alone = run => async (...args) => {
    const lock = file + '.lock'
    try { mkdirSync(lock) } catch {
      throw Error('Another pickup command uses this checkout. If none is running, remove aiur-donate-pickup.json.lock from its Git folder.')
    }
    try { return await run(...args) } finally { rmdirSync(lock) }
  }

  /** Look for the exact line from this account on its ticket. An incomplete list cannot show that it is missing. */
  async function posted({ issue, at }, line) {
    const since = encodeURIComponent(new Date(at-10*60_000).toISOString())
    const rows = await get('issues/' + issue + '/comments?per_page=100&since=' + since)
    requireThat(Array.isArray(rows) && rows.length < 100, 'Cannot read all recent ticket comments. Nothing posted.')
    return rows.some(row => row.user?.id === user.id && row.body === line)
  }

  /** Make the only attempt to post one line. */
  async function publish(saved, line, sent, mark) {
    if (await posted(saved,line)) { mark(); return 'Comment is on the ticket.' }
    if (sent) return 'Comment unconfirmed. Check the ticket. It is never posted twice automatically. If it is missing there, post the printed line by hand.'
    mark()
    try {
      const row = await send('issues/' + saved.issue + '/comments', line)
      if (row?.user?.id === user.id && row.body === line) return 'Posted on the ticket.'
    } catch {}
    return 'Comment unconfirmed. Run the same command again to look for it.'
  }

  /** Check the queue and live priority before a request, or for this checkout's own pickup. */
  async function available(task, base) {
    const saved = load()
    await free(units(await readOrderPage(get, base)), task.issue, get, saved?.account === user.id ? operationFor(user.id, saved) : undefined)
  }

  /** Require the lead's live confirmation for this checkout, its scope and the published queue. */
  async function confirmed(task, base) {
    const saved = load()
    const page = await readOrderPage(get, base)
    const queue = units(page)
    const own = saved?.account === user.id ? ownPickup(page, task, saved, Date.now()) : undefined
    if (!own) {
      requireThat(!names(page,saved), 'Your pickup is for another scope or an earlier V1 commit, or has expired. Stop. Run return, then request again.')
      const taken = queue.claims.some(pick => pick.issue === task.issue || pick.files.some(name => task.files.includes(name)))
      throw Error(taken ? 'Another pickup holds this ticket or file. Do not start. Run return, then next.'
        : 'No confirmed pickup for this checkout. Do not start. Run request, then wait for the published queue.')
    }
    await free(queue, task.issue, get, own.op)
    return own
  }

  async function request(issue, base, project, pr, flag) {
    requireThat(!flag || flag === post, 'Use --post only if the setup allows a public pickup request.')
    requireThat(!git('status','--porcelain') && git('merge-base','HEAD',base) === base &&
      (pr || git('rev-parse','HEAD') === base), 'Use a clean, fresh V1 checkout.')
    let saved = load()
    if (saved?.returned) {
      const open = saved.sent || await posted(saved,formatRequest(saved))
      requireThat(!open || await posted(saved,saved.returned),
        'The return of #' + saved.issue + ' is not on its ticket yet. Post it first.')
      saved = undefined
    } else if (saved) requireThat(saved.issue === issue && saved.base === base && saved.account === user.id && saved.pr === pr,
      'This checkout already has a pickup of #' + saved.issue + '. Run return first.')
    const { task } = await free(units(await readOrderPage(get, base)), issue, get, saved && operationFor(user.id, saved))
    await eligible(task, user, get, project, pr)
    if (!saved) replace(saved = prepare(task, base, user.id, Date.now(), pr))
    const line = formatRequest(saved)
    console.log(line)
    console.log(flag ? await publish(saved, line, saved.sent, () => replace({...saved,sent:true}))
      : 'Nothing posted. This line reserves nothing. Add --post only if the setup allows it.')
    console.log('Do not edit until start accepts the published pickup.')
  }

  /** Work that no PR shows must not disappear behind a return. */
  async function unchanged(saved, head) {
    if (head !== saved.base) {
      const latest = (await get('git/ref/heads/v1')).object.sha
      requireThat(head === latest || git('merge-base',head,latest) === head,
        'Commits without a PR. Name the PR, or keep them on another branch and check out the V1 base.')
    }
    const pulls = await get('pulls?state=open&base=v1&per_page=100')
    requireThat(Array.isArray(pulls) && pulls.length < 100 &&
      !pulls.some(row => row.user?.id === user.id && row.head?.ref === 'donate/' + saved.issue), 'Your PR is still open. Name it in the return.')
  }

  async function giveBack(issue, pr, flag) {
    requireThat(!flag || flag === post, 'Use --post only if the setup allows a public return.')
    let saved = load()
    requireThat(saved?.issue === issue && saved.account === user.id, 'No pickup of this ticket in this checkout.')
    if (!saved.returned || pr) {
      const head = git('rev-parse','HEAD')
      requireThat(!git('status','--porcelain'), 'Unsaved changes. Keep the pickup and resolve them first.')
      if (pr) {
        const pull = await get('pulls/' + pr)
        requireThat(pull.user?.id === user.id && pull.head?.sha === head && pull.head.ref === 'donate/' + issue,
          'This checkout differs from the PR. Keep the pickup.')
      } else await unchanged(saved,head)
      const line = formatReturn({ issue, op:operationFor(user.id,saved), ...(pr && {work:{pr,head}}) })
      // Close this checkout first. It can never start again on the returned pickup.
      if (line !== saved.returned) replace(saved = {...saved, returned:line, returnSent:false})
    }
    console.log(saved.returned)
    console.log(flag ? await publish(saved, saved.returned, saved.returnSent, () => replace({...saved,returnSent:true}))
      : 'Nothing posted. The files stay occupied until the lead checks this return.')
  }

  return { available, confirmed, request: alone(request), giveBack: alone(giveBack) }
}
