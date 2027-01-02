import { existsSync, mkdirSync, readFileSync, renameSync, rmdirSync, writeFileSync } from 'node:fs'
import { formatRequest, formatReturn, names, operationFor, ownPickup, packetFor, prepare } from './pickup.ts'
import { eligible, free, nextOffer, policy, requireThat, units } from './plan.mjs'
import { readOrderPage } from './queue.ts'

const post = '--post'

const helper = 'node components/donate/donate.mjs '
// The usage readings of SKILL.md. Every command that leads to work needs a fresh copy.
const usage = ' < ~/usage.json'
/** A command that was killed leaves this folder behind. Nothing here can tell that from one that still runs, so only the donor removes it. */
export const locked = 'aiur-donate-pickup.json.lock'
/** What the donor reads while the checkout is locked. */
export const busy = 'Another pickup command of this checkout still runs, or one was interrupted. Do not edit. A confirmed pickup keeps its files.\n' +
  'Next: wait until it has ended, then run the same command again. ' +
  'Only the donor decides to clear the lock, after checking that no such command runs any more. An agent asks them first. The donor then runs: ' +
  helper + 'stop && rmdir "$(git rev-parse --git-path ' + locked + ')"'

/**
 * The donor's side of a shared pickup. Each public line needs the explicit --post flag.
 * @param io - The calling helper's checkout, GitHub reader and single comment writer.
 */
export function pickups({ git, get, send, user }) {
  const file = git('rev-parse','--path-format=absolute','--git-path','aiur-donate-pickup.json')
  const session = git('rev-parse','--path-format=absolute','--git-path','aiur-donate.json')
  const worked = ({ pr, base }) => !!git('status','--porcelain') || (!pr && git('rev-parse','HEAD') !== base)
  /** The next complete command for a confirmed pickup in this checkout. Existing work needs the guide, not a start. */
  function begin({ issue, pr, base }) {
    if (existsSync(session)) return helper + 'verify ' + issue + usage
    if (worked({ pr, base }))
      return 'this checkout has work. Return it if the draft is open. Otherwise see “After 15 minutes” in components/donate/SKILL.md.'
    return pr ? helper + 'revise ' + issue + ' ' + pr + ' --spare-only' + usage
      : '(git switch donate/' + issue + ' 2>/dev/null || git switch -c donate/' + issue + ') && ' + helper + 'start ' + issue + ' --spare-only' + usage
  }
  /** A session ends before its pickup is returned. */
  const end = ({ issue, pr }) => existsSync(session) ? helper + 'stop' : helper + 'return ' + issue + (pr ? ' ' + pr : '') + ' --post'
  const load = () => existsSync(file) ? JSON.parse(readFileSync(file,'utf8')) : undefined
  function replace(value) {
    writeFileSync(file + '.next', JSON.stringify(value), { mode:0o600, flush:true })
    renameSync(file + '.next', file)
  }
  /** One request, return, start or revision at a time in this checkout. Otherwise two could save different secrets, or a session could begin during a return. */
  const alone = run => async (...args) => {
    const lock = file + '.lock'
    try { mkdirSync(lock) } catch { throw Error(busy) }
    try { return await run(...args) } finally { rmdirSync(lock) }
  }

  /** Look for the exact line from this account on its ticket. An incomplete list cannot show that it is missing. */
  async function posted({ issue, at }, line) {
    const since = encodeURIComponent(new Date(at-10*60_000).toISOString())
    const rows = await get('issues/' + issue + '/comments?per_page=100&since=' + since)
    requireThat(Array.isArray(rows) && rows.length < 100, 'Cannot read all recent ticket comments. Nothing posted.')
    return rows.some(row => row.user?.id === user.id && row.body === line)
  }

  /** Whether this request is, or may be, on its ticket. */
  const asked = async saved => !!saved.sent || posted(saved,formatRequest(saved))

  /** Make the only attempt to post one line. */
  async function publish(saved, line, sent, mark) {
    if (await posted(saved,line)) { mark(); return { there:true, text:'Comment is on the ticket.' } }
    if (sent) return { text:'Comment unconfirmed. Check the ticket. It is never posted twice automatically. If it is missing there, post the printed line by hand.' }
    mark()
    try {
      const row = await send('issues/' + saved.issue + '/comments', line)
      if (row?.user?.id === user.id && row.body === line) return { there:true, text:'Posted on the ticket.' }
    } catch {}
    return { text:'Comment unconfirmed. Run the same command again to look for it.' }
  }

  /** Check the queue and live priority before a request, or for this checkout's own pickup. */
  async function available(task, base) {
    const saved = load(), page = await readOrderPage(get, base)
    await free(units(page), task.issue, get, saved?.account === user.id ? operationFor(user.id, saved) : undefined)
    const open = saved?.account === user.id && saved.issue === task.issue && !saved.returned && await asked(saved)
    if (!open) await comesFirst(page, task.issue, policy, helper + 'next')
  }

  /** The lead confirms only the Scheduler's next ticket for this donor, so a request for another one would stay open. */
  async function comesFirst(page, issue, project, next) {
    const first = (await nextOffer(user, get, project, page))?.task.issue
    requireThat(first === issue, (first ? '#' + first + ' comes before #' + issue + ' now.' : 'No ticket can start now.') + ' Nothing posted.\nNext: ' + next)
  }

  const asOf = ({ issue, at }) => 'Your request for #' + issue + ' of ' + new Date(at).toISOString().slice(0,16).replace('T',' ') + ' UTC is on its ticket'
  /** One text for every command while the lead has not answered. Silence is no refusal. */
  const waiting = ({ issue, at, pr, base }) => asOf({issue,at}) +
    ' and has no answer yet. Do not edit, and do not post again. Ask for no other ticket meanwhile. ' +
    'The project usually answers within a few minutes, but its host may be stopped, and a refusal may not be shown here. ' +
    'Time alone ends nothing. After an hour without an answer, or earlier to give it up, run ' + end({issue,pr}) + '. This checkout can then never start on it, even if a confirmation comes later.\nNext: ' + (worked({pr,base}) ? begin({issue,pr,base}) : 'wait a few minutes, then run: ' + begin({issue,pr,base}))
  /** Another order says nothing about the lead's answer, and the page can show that answer later. Only a visible return ends the request. */
  async function outlook(saved, page) {
    const first = saved.pr ? undefined : (await nextOffer(user, get, policy, page))?.task.issue
    if (!saved.pr && !first) return 'Your request for #' + saved.issue + ' is on its ticket, but no ticket can start now. It stays open and can still be confirmed later. ' +
      'Do not edit. Keep it, or give it up with ' + end(saved) + '.\nNext: wait a few minutes, then run: ' + helper + 'next'
    return !first || first === saved.issue ? waiting(saved) : asOf(saved) + '. #' + first +
      ' comes first on the page now, but that does not end your request. It may already be confirmed, and the page cannot show that yet. ' +
      'Do not edit, do not post again, and do not return it because of the order. Ask for no other ticket meanwhile. ' +
      'After an hour without an answer, or earlier to give it up, run ' + end(saved) + '. That also gives up a pickup that was confirmed but never shown.' +
      '\nNext: wait a few minutes, then run: ' + helper + 'next'
  }
  const holds = (queue, issue, files = []) => queue.claims.some(pick => pick.issue === issue || pick.files.some(name => files.includes(name)))

  /**
   * Tell about this checkout's own open request before another ticket is offered.
   * @param base - The current V1 commit, which the published page may not cover yet.
   */
  async function open(page, base = page.base) {
    const saved = load()
    if (!saved || saved.account !== user.id) return
    const sent = await asked(saved)
    if (saved.returned) return !sent || await posted(saved,saved.returned) ? undefined
      : 'Your return of #' + saved.issue + ' is not on its ticket yet, so its files stay held.\nNext: ' + helper + 'return ' + saved.issue + ' --post'
    if (page.mode === 'planning' && !sent) return 'The queue is paused. Your request for #' + saved.issue + ' was never posted. Close it here without a public comment.\nNext: ' + helper + 'return ' + saved.issue + (saved.pr ? ' ' + saved.pr : '')
    if (page.mode === 'planning') return 'The queue is paused, and this checkout still has its request or pickup of #' + saved.issue + '. Do not edit it or start. Keep work without a PR on another branch.' +
      (worked(saved) ? ' If the draft is open, add its PR number before --post.' : '') + '\nNext: ' + end(saved)
    const { issue } = saved, queue = units(page), { task } = queue.find(issue) ?? {}
    const back = ' If you opened a draft, add its PR number before --post.\nNext: ' + end(saved)
    if (saved.base !== page.base || saved.base !== base) return 'V1 has a new commit, so your request or pickup of #' + issue + ' has ended. Do not start or edit. Keep commits without a PR on another branch first.' + back
    if (task && ownPickup(page, task, saved, Date.now())) return 'Your pickup of #' + issue + ' is confirmed for this checkout. If ' +
      (saved.pr ? 'your revision is already on the PR' : 'your draft is already open') + ', run ' + helper +
      'stop, then ' + helper + 'return ' + issue + ' ' + (saved.pr ?? 'PR_NUMBER') + ' --post.\nNext: ' + begin(saved)
    if (!task || names(page,saved) || holds(queue, issue, task.files)) return 'Your request for #' + issue + ' did not win or has ended. Do not edit.' + back
    if (await posted(saved,formatRequest(saved))) return outlook(saved,page)
    if (saved.sent) return 'Your request for #' + issue + ' is not on its ticket. Check the ticket. If it is missing, post this line by hand: ' + formatRequest(saved)
    const first = saved.pr ? issue : (await nextOffer(user, get, policy, page))?.task.issue
    if (first !== issue) return 'Your request for #' + issue + ' is only saved in this checkout, and ' + (first ? '#' + first + ' comes first now.' : 'no ticket can start now.') +
      ' Close it here without a public comment.\nNext: ' + helper + 'return ' + issue
    return 'Your request for #' + issue + ' is only saved in this checkout. Without permission for public requests, stop here.\nNext: ' + helper + 'request ' + issue +
      (saved.pr ? ' ' + saved.pr : '') + ' --post' + usage
  }

  /** Require the lead's live confirmation for this checkout, its scope and the published queue. */
  async function confirmed(task, base, pr) {
    const saved = load()
    const page = await readOrderPage(get, base)
    const queue = units(page)
    const own = saved?.account === user.id ? ownPickup(page, task, saved, Date.now()) : undefined
    if (!own) {
      if (page.mode !== 'pickup') throw Error(await open(page) ?? 'The queue is paused. Nobody can claim a file yet.')
      requireThat(!names(page,saved), 'Your pickup is for another scope or an earlier V1 commit, or has expired. Stop. Return it, then request again.\nNext: ' + (saved && end(saved)))
      const mine = saved && !saved.returned && saved.issue === task.issue && saved.base === base && saved.account === user.id
      throw Error(holds(queue, task.issue, task.files) ? 'Another pickup holds this ticket or file. Do not start.\nNext: ' + (saved && !saved.returned ? end(saved) : helper + 'next')
        : mine && await posted(saved,formatRequest(saved)) ? 'No confirmed pickup yet. ' + await outlook(saved,page)
        : 'No confirmed pickup for this checkout. Do not start. Ask for it, then wait for the published queue.\nNext: ' + helper + 'request ' + task.issue + (pr ? ' ' + pr : '') + ' --post' + usage)
    }
    const latest = await free(queue, task.issue, get, own.op)
    requireThat(packetFor(latest.task,base) === saved.packet, 'The queue changed this task during the check. Stop and run the command again.')
    return own
  }

  async function request(issue, base, project, pr, flag) {
    requireThat(!flag || flag === post, 'Use --post only if the setup allows a public pickup request.')
    requireThat(!git('status','--porcelain') && git('merge-base','HEAD',base) === base &&
      (pr || git('rev-parse','HEAD') === base), 'Use a clean, fresh V1 checkout.')
    let saved = load()
    if (saved?.returned) {
      requireThat(!await asked(saved) || await posted(saved,saved.returned),
        'The return of #' + saved.issue + ' is not on its ticket yet. Post it first.')
      saved = undefined
    } else if (saved) requireThat(saved.issue === issue && saved.base === base && saved.account === user.id && saved.pr === pr,
      'This checkout already has a pickup of #' + saved.issue + '. Run return first.')
    const page = await readOrderPage(get, base)
    const { task } = await free(units(page), issue, get, saved && operationFor(user.id, saved))
    await eligible(task, user, get, project, pr)
    const sent = saved && await asked(saved)
    if (!sent && !pr) await comesFirst(page, issue, project, saved ? end(saved) : helper + 'next')
    requireThat(!saved || saved.packet === packetFor(task,base), 'The queue changed the task of #' + issue + ' after this request. Run return, then request again.')
    if (!saved) replace(saved = prepare(task, base, user.id, Date.now(), pr))
    const line = formatRequest(saved)
    console.log(line)
    const result = flag ? await publish(saved, line, saved.sent, () => replace({...saved,sent:true}))
      : { text:'Nothing posted. This line reserves nothing. Add --post only if the setup allows it.' }
    console.log(result.text)
    console.log(result.there ? sent ? await open(page) : waiting(saved) : 'Do not edit until start accepts the published pickup.')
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
    // A session may have begun before this command got the lock. None can begin now.
    requireThat(!existsSync(session), 'End the local session with stop first.')
    let saved = load()
    requireThat(saved?.issue === issue && saved.account === user.id, 'No pickup of this ticket in this checkout.')
    if (!saved.returned || pr) {
      const head = git('rev-parse','HEAD')
      requireThat(!git('status','--porcelain'), 'Unsaved changes. Keep the pickup and resolve them first.')
      if (pr) {
        const pull = await get('pulls/' + pr)
        requireThat(pull.user?.id === user.id && pull.head?.sha === head && pull.head.ref === 'donate/' + issue,
          'This checkout differs from the PR. Keep the pickup.')
        const files = await get('pulls/' + pr + '/files?per_page=100')
        requireThat(Array.isArray(files) && files.length === saved.files.length && saved.files.every(name => files.some(row => row.filename === name)),
          'The PR must change exactly ' + saved.files.join(', ') + '. Complete it first.')
      } else await unchanged(saved,head)
      const line = formatReturn({ issue, op:operationFor(user.id,saved), ...(pr && {work:{pr,head}}) })
      // Close this checkout first. It can never start again on the returned pickup.
      if (line !== saved.returned) replace(saved = {...saved, returned:line, returnSent:false})
    }
    if (!await asked(saved))
      return console.log('Your request for #' + issue + ' was never posted, so it holds no file. It is closed here without a public comment.\nNext: ' + helper + 'next')
    console.log(saved.returned)
    const result = flag ? await publish(saved, saved.returned, saved.returnSent, () => replace({...saved,returnSent:true}))
      : { text:'Nothing posted. Until this line is on the ticket, the request stays open or its files stay held.' }
    console.log(result.text)
    // Until the line is on the ticket, this return is still the next thing to finish.
    if (result.there) console.log('This checkout is finished. Keep it. If the project confirmed it, its files stay held until the lead checks this return.\nNext: in a fresh V1 clone beside this one, and only with spare allowance, run: ' + helper + 'next')
  }

  return { alone, open, available, confirmed, request: alone(request), giveBack: alone(giveBack) }
}
