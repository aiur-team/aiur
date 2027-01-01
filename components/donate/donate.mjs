#!/usr/bin/env node
import { execFileSync, spawnSync } from 'node:child_process'
import { readFileSync, writeFileSync, unlinkSync, existsSync } from 'node:fs'
import { isDeepStrictEqual } from 'node:util'
import { feedback } from './feedback.mjs'
import { session } from './session.mjs'
import { enforceModel, discover, providerURL } from './models.mjs'
import { announce, notice, recentStarts } from './notice.mjs'
import { checkPreview, preview, reminder } from './preview.mjs'
import { busy, locked, pickups } from './dispatch.mjs'
import { readOrderPage } from './queue.ts'
import { eligible, nextOffer, policy, repo, requireThat, root, units } from './plan.mjs'

// Public release metadata only. Never send a token, account identifier or prompt.
async function catalog(url) {
  const result = await fetch(url, { signal:AbortSignal.timeout(12000), cache:'no-store' })
    .catch(() => { throw Error('Cannot reach the release catalog. Check your connection and try again.') })
  const dest = new URL(result.url)
  const origins = url.startsWith('https://developers.openai.com/')
    ? ['https://developers.openai.com','https://learn.chatgpt.com'] : ['https://platform.claude.com']
  requireThat(result.ok && origins.includes(dest.origin) && Number(result.headers.get('age') ?? 0) < 3600,
    'Refresh the vendor catalog.')
  return result.text()
}

function run(name, ...args) {
  try {
    return execFileSync(name, args, { cwd:root, encoding:'utf8', timeout:15000,
      stdio:['ignore','pipe','pipe'], maxBuffer:4*1024*1024 }).trimEnd()
  } catch {
    throw Error('Cannot verify ' + name + ' ' + args[0] + '. Check your installation, login and connection.')
  }
}
const git = (...args) => run('git', ...args)
const api = path => JSON.parse(run('gh', 'api', '--hostname', 'github.com', path))
const get = path => api('repos/' + repo + '/' + path)
const post = (path, body) => JSON.parse(run('gh','api','--hostname','github.com',
  'repos/' + repo + '/' + path,'--method','POST','-f','body='+body))

async function localModel() {
  const current = await session()
  const { family, model } = await enforceModel(current.model, policy.families, catalog)
  const codex = current.provider === 'codex'
  requireThat(codex === (family === 'astra'), 'The model does not match the local agent.')
  if (codex) {
    // Codex writes login status to stderr. Do not print account details.
    const status = runCodexLogin()
    requireThat(/logged in (?:using|with) (?:a )?ChatGPT\b/i.test(status), 'Use a ChatGPT subscription login.')
  } else {
    const status = JSON.parse(run('claude', 'auth', 'status'))
    requireThat(status.loggedIn === true && status.authMethod === 'claude.ai',
      'Use your Claude subscription in the official Claude Code app.')
  }
  console.log('Local session model matches the current release:', model)
  return current
}

function runCodexLogin() {
  const { status, stdout, stderr } = spawnSync('codex', ['login','status'],
    { cwd:root, encoding:'utf8', timeout:12000, stdio:['ignore','pipe','pipe'] })
  requireThat(status === 0, 'Cannot confirm Codex login. Use the official CLI with your ChatGPT subscription.')
  return stdout + '\n' + stderr
}

/** Give a new contributor one reason and one next step. A candidate is never a claim. */
async function showNext() {
  const again = 'then run next again.'
  let base, page, offer, mine
  const skipped = []
  try {
    page = await readOrderPage(get)
    if (page.mode === 'planning') {
      units(page)
      // A paused queue must not hide what this checkout still holds.
      const held = await pickups({git,get,send:post,user:api('user')}).open(page)
      if (held) console.log(held+'\n')
      return console.log('Shared pickup is pending. The queue has work, but you cannot claim it yet. See https://github.com/'+repo+'/issues/10456. '+
        'Open questions and past reports for agreed read-only work: https://github.com/'+repo+'/blob/handoff/v1-lead/docs/product-review/queue/PICKUP.md')
    }
    base = get('git/ref/heads/v1').object.sha
    const user = api('user')
    mine = await pickups({git,get,send:post,user}).open(page, base)
    if (!mine && git('rev-parse','HEAD') === base && page.base === base) offer = await nextOffer(user, get, policy, page, skipped)
  } catch (error) {
    const reason = error.code || error instanceof SyntaxError || error instanceof TypeError ? 'Cannot read trusted local or provider state.' : error.message
    throw Error('A check failed, so no ticket is offered. '+reason+' Next: resolve this, '+again)
  }
  if (mine) return console.log(mine)
  requireThat(git('rev-parse','HEAD') === base, 'This checkout is not the current V1. Next: make a fresh V1 clone beside this one, for example for a second ticket, and keep this one, '+again)
  requireThat(page.base === base, 'The queue does not cover the newest V1 commit yet. Your checkout is fine. Next: wait for the queue update, '+again)
  if (!offer) {
    const live = skipped.filter(row=>row.reason).map(row=>'#'+row.issue+' '+row.reason)
    if (skipped.length && !live.length) return console.log('No available Donate task. Every ticket that could start now is taken: '+
      skipped.map(row=>'#'+row.issue).join(', ')+'. Do not start work. Next: wait for a return, '+again)
    return console.log('No available Donate task. No queued ticket can start now. Do not start work.'+(live.length ? ' On GitHub, '+live.join('; ')+'.' : '')+
      ' Next: run list to see why each other one waits.')
  }
  const { task, recent, position, priority } = offer
  console.log('Candidate #'+task.issue+', P'+priority+', queue position '+position+'. It is not yours yet. No assignment needed.')
  if (recent) console.log('Someone posted a start note here. It reserves nothing. The shared pickup decides.')
  console.log('https://github.com/'+repo+'/issues/'+task.issue, '\n'+task.title, '\nResult:', task.caller, '\nFiles:', task.files.join(', '))
  if (task.ownerAction) console.log('Left for the owner:', task.ownerAction)
  console.log('Next: node components/donate/donate.mjs check '+task.issue)
}

async function main([action = 'list', value, consent, publicNotice, ...extra]) {
  requireThat(!extra.length, 'Unexpected argument.')
  if (action === 'stop') {
    const file = git('rev-parse','--path-format=absolute','--git-path','aiur-donate.json')
    if (existsSync(file)) unlinkSync(file)
    // A start that still runs sees this and ends without a session.
    if (existsSync(git('rev-parse','--path-format=absolute','--git-path',locked))) console.log(busy)
    console.log('Session ended. Stop editing. Manage future work in your agent settings. Public comments and draft PRs stay on GitHub.')
    return
  }
  if (action === 'model') {
    requireThat(!value, 'Model is read from this session. Do not supply a model name.')
    await localModel()
    console.log('Model check only. No task authorized. Confirm included usage in your provider app.')
    return
  }
  if (action === 'preview' || action === 'reminder') {
    requireThat(!value, 'Read the local usage snapshot from stdin.')
    const { result } = preview()
    if (action === 'reminder') process.stdout.write(reminder(result))
    else console.log('Estimate only, in percentage points of each plan limit. No work authorized.', JSON.stringify(result,null,2))
    return
  }
  if (action === 'next') {
    requireThat(!value, 'Use next without an issue number.')
    return showNext()
  }
  if (action === 'list') {
    const queue = units(await readOrderPage(get))
    console.log('Build Queue', queue.revision+'. This list grants no work. Run next for a live check.')
    for (const issue of queue.issues) {
      const {position,priority,task,waits} = queue.find(issue)
      console.log(position+'. P'+priority, '#'+issue, task?.title ?? '', waits.length ? '\n  Waits: '+waits.join('. ') : '\n  Free in the queue: '+task.files.join(', '))
    }
    return
  }
  if (action === 'models') {
    const fetched = new Map()
    for (const family of policy.families) {
      const url = providerURL(family)
      if (!fetched.has(url)) fetched.set(url, await catalog(url))
      console.log(family, discover(family, fetched.get(url)))
    }
    return
  }

  const path = git('rev-parse','--path-format=absolute','--git-path','aiur-donate.json')
  requireThat(['request','return','check','start','verify','ready','review','revise'].includes(action),
    'Use next, preview, reminder, list, models, model, check, request, start, verify, ready, review, revise, return or stop.')
  requireThat(/^[1-9]\d{0,8}$/.test(value), 'Choose an issue from the Build Queue.')
  const issue = Number(value)
  if (action === 'request' || action === 'return') {
    const named = consent && consent !== '--post'
    const pr = named ? Number(consent) : undefined, flag = named ? publicNotice : consent
    requireThat((!named || (/^[1-9]\d*$/.test(consent) && Number.isSafeInteger(pr))) && (named || !publicNotice),
      'Supply an optional PR number, then --post.')
    requireThat(!existsSync(path), 'End the local session with stop first.')
    // Nobody should hold a ticket that they have no allowance to work on.
    if (action === 'request' && flag) checkPreview(preview())
    const shared = pickups({git,get,send:post,user:api('user')})
    return action === 'return' ? shared.giveBack(issue,pr,flag)
      : shared.request(issue,get('git/ref/heads/v1').object.sha,policy,pr,flag)
  }
  const start = action === 'start'
  const revise = action === 'revise'
  const follow = revise || action === 'review'
  if (follow) requireThat(/^[1-9]\d*$/.test(consent) && Number.isSafeInteger(Number(consent)),
    'Supply the numeric PR number after the issue.')
  if (start || revise) {
    requireThat(revise ? publicNotice === '--spare-only' :
      consent === '--spare-only' && (!publicNotice || publicNotice === '--announce'),
      'Require fully spare usage, no paid fallback and a setup that allows any announcement.')
    requireThat(!existsSync(path), 'An existing permission needs attention. Stop it before continuing.')
  } else requireThat((follow || !consent) && !publicNotice, 'Unexpected consent argument.')

  const user = api('user')
  const base = get('git/ref/heads/v1').object.sha
  const task = units(await readOrderPage(get,action==='review' ? undefined : base)).find(issue)?.task
  requireThat(task, 'The Build Queue describes no contribution for this ticket.')
  const head = git('rev-parse','HEAD')
  if (action === 'review') {
    console.log(JSON.stringify(await feedback(task,user,get,Number(consent),head,base)))
    return // No model work, allowance read, comment or grant.
  }
  const current = await localModel()
  requireThat(/^[0-9a-f]{40}$/.test(base) && git('merge-base', 'HEAD', base) === base,
    'The V1 branch moved. Stop and review the current scope from a fresh clone.')
  const saved = existsSync(path) ? JSON.parse(readFileSync(path,'utf8')) : null
  const revision = revise ? {pr:Number(consent),head} : saved?.revision
  const status = await eligible(task, user, get, policy, revision?.pr)
  if (revision) {
    const result = await feedback(task,user,get,revision.pr,revision.head,base)
    requireThat(result.state !== 'APPROVED', 'Already approved. Leave the decision to the owner.')
    // Save only a trusted identity and public metadata. No review text is ever executed.
    const evidence = {state:result.state,owner:result.owner}
    if (revise) revision.evidence = evidence
    else requireThat(isDeepStrictEqual(evidence,revision.evidence), 'Review changed. Stop and recheck the trusted review.')
  }
  const shared = pickups({git,get,send:post,user})
  if (action === 'check') {
    await shared.available(task,base)
    console.log('Eligible issue. Check usage and the setup preferences for public start notes.')
    console.log(notice(current.model))
    console.log('With permission for the public request.\nNext: node components/donate/donate.mjs request '+task.issue+' --post < ~/usage.json')
    return
  }
  // A start, every recheck and publication need the same live pickup. Only the lead's desk grants it.
  const pick = await shared.confirmed(task,base,revision?.pr)
  const key = { base, issue:task.issue, account:user.id, pickup:pick.op, generation:pick.generation, ...current }

  const branch = 'donate/' + task.issue
  requireThat(git('branch', '--show-current') === branch, 'Use a dedicated branch named ' + branch + '.')
  if (start || revise) return shared.alone(async () => {
    // Another one may have begun a session before this one got the lock.
    requireThat(!existsSync(path), 'An existing permission needs attention. Stop it before continuing.')
    requireThat(!git('status','--porcelain') && (revise || head === base), 'Use a clean copy of the verified revision.')
    if (revise) requireThat(git('diff','--name-only','--no-renames','-z',base,head).split('\0')
      .filter(Boolean).every(f=>task.files.includes(f)), 'Unexpected files in this PR. Stop and review.')
    const reading = preview()
    const end = Math.min(checkPreview(reading),pick.expiresAtMs)
    // Reserve locally before the only write to GitHub. An uncertain start is never retried.
    writeFileSync(path, JSON.stringify({pending:true}), { mode:0o600, flag:'wx' })
    if (start) {
      const active = await recentStarts(task,get)
      if (active?.length) console.log('Recent start. Prefer another issue if work overlaps. No duplicate comment posted.')
      else if (publicNotice) console.log(await announce(task,user,get,post,current.model))
      else console.log('No public note requested. Check for overlapping work.')
    }
    const updated = await eligible(task,user,get,policy,revision?.pr)
    const again = await shared.confirmed(task,base)
    requireThat(again.op===pick.op && again.generation===pick.generation && updated===status && Date.now()<end && get('git/ref/heads/v1').object.sha===base,
      'Time or scope changed while announcing. Stop before editing.')
    // Only stop removes this file, and that can happen at any moment. Never create it again.
    try { writeFileSync(path, JSON.stringify({key,status:updated,end,limits:reading.limits,revision}), { flag:'r+' }) } catch (error) {
      throw error.code === 'ENOENT' ? Error('The session was stopped while it began. Do not edit.') : error
    }
    console.log('Work session valid until', new Date(end).toISOString(), 'Recheck usage and scope before continuing.')
    console.log('Only edit', task.files.join(' and '), '\nRead the ticket', task.brief ? 'and: node docs/v1.mts '+task.brief : 'and V1.md')
    if (task.ownerAction) console.log('Left for the owner:', task.ownerAction)
  })()
  requireThat(saved, 'No local permission. Check the setup authorization and run start or revise.')
  requireThat(!saved.pending, 'Interrupted start. Check GitHub before clearing local permission.')
  requireThat(isDeepStrictEqual(key,saved.key) && status===saved.status &&
    Number.isFinite(saved.end) && Date.now() < saved.end,
    'Time, session, scope or ownership changed. Stop work and recheck the setup authorization.')
  checkPreview(preview(),saved.limits)
  const names = git('diff','--no-renames','--name-only','-z',base).split('\0').filter(Boolean)
  names.push(...git('ls-files','--others','--exclude-standard','-z').split('\0').filter(Boolean))
  requireThat(names.every(f => task.files.includes(f)), 'Out-of-scope changes. Stop and review locally.')
  if (action === 'verify') return console.log('Same account, session and issue scope. Stop by', new Date(saved.end).toISOString())
  requireThat(git('show','-s','--format=%P','HEAD') === (revision?.head ?? base),
    'Share exactly one commit on the verified revision. Do not include earlier work.')
  requireThat(!git('status','--porcelain') && task.files.every(f => names.includes(f)) &&
    git('diff','--raw','--no-renames',base,'HEAD').split('\n').every(line => /^:\d{6} 100644 [a-f0-9]+ [a-f0-9]+ [AM]\t/.test(line)),
    'Commit exactly the listed regular files. Review the complete diff before sharing.')
  console.log('Check the setup authorization for this exact head:',git('rev-parse','HEAD'),'on',branch,'for',repo,'base v1.')
  if (revision) console.log('Update only the same fork PR #'+revision.pr+'. Request fresh review. No force push.')
  else console.log('Draft only. Use components/donate/PR.md with Refs #'+task.issue+' and local model '+current.model+'.')
  console.log('Agents review only. The human project owner decides on this exact head. Never auto-merge.')
}

main(process.argv.slice(2)).catch(error => {
  console.error('Donate stopped.',error.code || error instanceof SyntaxError ? 'Cannot read trusted local or provider state.' : error.message)
  process.exitCode = 1
})
