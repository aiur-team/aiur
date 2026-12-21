#!/usr/bin/env node
import { execFileSync, spawnSync } from 'node:child_process'
import { readFileSync, writeFileSync, unlinkSync, existsSync } from 'node:fs'
import { isDeepStrictEqual } from 'node:util'
import { session } from './session.mjs'
import { enforceModel, discover, providerURL } from './models.mjs'
import { assigned, expiry, offers, policy, repo, requireThat, root } from './plan.mjs'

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

async function main([action = 'list', value, reset, consent, ...extra]) {
  requireThat(!extra.length, 'Unexpected argument.')
  if (action === 'stop') {
    const file = git('rev-parse','--path-format=absolute','--git-path','aiur-donate.json')
    if (existsSync(file)) unlinkSync(file)
    console.log('Local permission removed. Stop editing. Published work and GitHub assignment are unchanged.')
    return
  }
  if (action === 'model') {
    requireThat(!value, 'Model is read from this session. Do not supply a model name.')
    await localModel()
    console.log('Model check only. No task authorized. Confirm included usage in your provider app.')
    return
  }
  const tasks = offers()
  if (action === 'list') {
    console.log('Candidates in build order. An open issue alone does not release work.')
    for (const task of tasks) console.log('#'+task.issue, task.title, '\n ', task.caller, '\n ', task.files.join(', '))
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
  requireThat(['check','start','verify','ready'].includes(action), 'Use list, models, model, check, start, verify, ready or stop.')
  const task = tasks.find(t => String(t.issue) === value)
  requireThat(task, 'Choose an issue from the project list.')
  const start = action === 'start'
  if (start) {
    requireThat(consent === '--spare-only', 'Confirm the reset, fully spare allowance and zero paid fallback with the donor first.')
    requireThat(!existsSync(path), 'An existing permission needs attention. Stop it before continuing.')
    expiry(reset, Date.now())
  } else requireThat(!reset && !consent, 'Unexpected consent argument.')

  const current = await localModel()
  const user = api('user')
  const base = get('git/ref/heads/v1').object.sha
  requireThat(/^[0-9a-f]{40}$/.test(base) && git('merge-base', 'HEAD', base) === base,
    'The V1 branch moved. Stop and review the current scope from a fresh clone.')
  const status = await assigned(task, user, get)
  const key = { base, issue:task.issue, account:user.id, status, ...current }
  if (action === 'check') {
    console.log('Assigned to you. Check included usage, credits and reset before giving permission.')
    return
  }

  const branch = 'donate/' + task.issue
  requireThat(git('branch', '--show-current') === branch, 'Use a dedicated branch named ' + branch + '.')
  if (start) {
    requireThat(git('rev-parse','HEAD') === base && !git('status','--porcelain'), 'Start from a clean copy of upstream v1.')
    const end = expiry(reset, Date.now())
    writeFileSync(path, JSON.stringify({key,end}), { mode:0o600, flag:'wx' })
    console.log('One supervised task until', new Date(end).toISOString(), 'No automatic repeat.')
    console.log('Only edit', task.files.join(' and '), '\nRead: node docs/v1.mts', task.issue)
    return
  }
  requireThat(existsSync(path), 'No local permission. Ask the donor before starting.')
  const saved = JSON.parse(readFileSync(path,'utf8'))
  requireThat(isDeepStrictEqual(key,saved.key) && Number.isFinite(saved.end) && Date.now() < saved.end,
    'Time, session, scope or ownership changed. Stop work and ask the donor.')
  const names = git('diff','--no-renames','--name-only','-z',base).split('\0').filter(Boolean)
  names.push(...git('ls-files','--others','--exclude-standard','-z').split('\0').filter(Boolean))
  requireThat(names.every(f => task.files.includes(f)), 'Out-of-scope changes. Stop and review locally.')
  if (action === 'verify') return console.log('Same assignment, session and edit scope. Stop by', new Date(saved.end).toISOString())
  requireThat(git('show','-s','--format=%P','HEAD') === base,
    'Share exactly one commit based on the verified V1 revision. Do not include earlier work.')
  requireThat(!git('status','--porcelain') && task.files.every(f => names.includes(f)) &&
    git('diff','--raw','--no-renames',base,'HEAD').split('\n').every(line => /^:\d{6} 100644 [a-f0-9]+ [a-f0-9]+ [AM]\t/.test(line)),
    'Commit only the assigned source and its regular test. Review both files before sharing.')
  console.log('Ready for donor review:',git('rev-parse','HEAD'),'on',branch,'for',repo,'base v1.')
  console.log('Include Refs #' + task.issue + ', exact test evidence and local model ' + current.model + '. Never publish session data.')
}

main(process.argv.slice(2)).catch(error => {
  console.error('Donate stopped.',error.code || error instanceof SyntaxError ? 'Cannot read trusted local or provider state.' : error.message)
  process.exitCode = 1
})
