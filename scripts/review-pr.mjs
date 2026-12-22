// Run from a trusted v1 checkout. This report never approves, merges or runs PR code.
import childProcess from 'node:child_process'

const repo = 'aiur-team/aiur'
const pulls = 'repos/' + repo + '/pulls'
const pinned = r => r?.id === 1241902373 && r.full_name === repo
// CODEOWNERS identities. Internal authorship (including the bot) is never approval.
const owners = new Set([1020682, 257914776])
const positive = n => Number.isSafeInteger(n) && n > 0
const sha = s => typeof s === 'string' && /^[a-f0-9]{40}$/.test(s)
const branch = s => typeof s === 'string' && s.length > 0 && !/[\s\x00-\x1f\x7f]/.test(s)
const bound = p => positive(p?.number) && p.state === 'open' && pinned(p.base?.repo)
  && branch(p.base.ref) && sha(p.base.sha) && sha(p.head?.sha)
const paths = {
  automation: /(^|\/)(\.github|\.circleci|scripts|checks|hooks|\.githooks|packaging|ci|deploy|\.gitlab-ci\.yml|dockerfile[^/]*|makefile|netlify\.toml|railway\.json)(\/|$)/,
  policy: /(^|\/)(codeowners|agents\.md|claude\.md|skill\.md|\.agents|\.claude|\.codex|\.aiur|\.gitmodules|\.gitattributes)(\/|$)/,
  dependencies: /(^|\/)(package(-lock)?\.json|.*\.lockb?|cargo\.toml|pnpm-lock\.yaml|go\.(mod|sum)|\.npmrc|mix\.exs|pyproject\.toml|requirements[^/]*\.txt)(\/|$)/,
  security: /(^|[\/._-])(auth|security|permissions?|credentials?|secrets?|tokens?|\.?env|keys?|pem)([\/._-]|$)/
}

export function classify(pr, files) {
  const valid = bound(pr)
  const known = pr.user?.type === 'User' && owners.has(pr.user.id)
  const source = pr.head?.repo
  const origin = !branch(pr.head?.ref) ? 'unknown'
    : source?.fork === true ? 'fork'
    : pinned(source) && source.fork === false ? 'internal' : 'unknown'
  const autoMerge = pr.auto_merge === null ? 'off' : pr.auto_merge ? 'enabled' : 'unknown'
  const labels = Array.isArray(pr.labels) ? pr.labels.map(l => l?.name) : []
  const donate = [pr.head?.ref, pr.title, pr.body, ...labels].some(s =>
    typeof s === 'string' && /(^|[^a-z0-9])donate([^a-z0-9]|$)/i.test(s.normalize('NFKC')))

  const sensitive = new Set()
  const seen = new Set()
  let complete = valid && positive(pr.changed_files) && files.length === pr.changed_files && files.length <= 3000
  for (const file of files) {
    if (seen.has(file?.filename) || typeof file?.status !== 'string') complete = false
    seen.add(file?.filename)
    const names = [file?.filename]
    if (file?.status === 'renamed' || file?.previous_filename != null) names.push(file?.previous_filename)
    for (const name of names) {
      if (typeof name !== 'string' || !name || /[\x00-\x1f\x7f]/.test(name)) {
        complete = false
        continue
      }
      const path = name.normalize('NFKC').toLowerCase().replaceAll('\\', '/')
      for (const [category, match] of Object.entries(paths)) if (match.test(path)) sensitive.add(category)
    }
  }
  const ordinary = valid && known && origin === 'internal' && !donate && complete && !sensitive.size
    && autoMerge === 'off' && typeof pr.title === 'string' && Array.isArray(pr.labels)
    && labels.every(name => typeof name === 'string') && (pr.body === null || typeof pr.body === 'string')
  return {
    number: positive(pr.number) ? pr.number : null,
    head: valid ? pr.head.sha : null, base: valid ? pr.base.sha : null,
    target: valid && ['main', 'v1'].includes(pr.base.ref) ? pr.base.ref : valid ? 'other' : 'unknown',
    scrutiny: ordinary ? 'ordinary' : 'highest', internalAuthor: known, origin, donate,
    autoMerge, filesComplete: complete, sensitive: [...sensitive].sort(),
    requires: 'human-owner-on-current-base-and-head', automaticApproval: false, automaticMerge: false
  }
}

function get(path, filter = '.') {
  return JSON.parse(childProcess.execFileSync('gh', ['api', '--hostname', 'github.com', '--method', 'GET', path, '--jq', filter],
    { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'], timeout: 30000, maxBuffer: 8 * 1024 * 1024 }))
}

function openNumbers(read) {
  const numbers = new Set()
  for (let page = 1; ; page++) {
    const rows = read(pulls + '?state=open&sort=created&direction=asc&per_page=100&page=' + page, 'map(.number)')
    if (!Array.isArray(rows) || rows.length > 100) throw Error('Incomplete PR list')
    for (const number of rows) {
      if (!positive(number) || numbers.has(number)) throw Error('Invalid or unstable PR list')
      numbers.add(number)
    }
    if (rows.length < 100) return [...numbers]
  }
}

function fileList(path, count, read) {
  const files = []
  // GitHub caps this endpoint at 3,000 files. Filter out patches inside gh.
  for (let page = 1; page <= 30; page++) {
    const rows = read(path + '/files?per_page=100&page=' + page, 'map({filename,previous_filename,status})')
    if (!Array.isArray(rows) || rows.length > 100) return []
    files.push(...rows)
    if (rows.length < 100 || files.length >= count) break
  }
  return files
}

function inspect(number, read) {
  const path = pulls + '/' + number
  const unknown = () => classify({ number }, [])
  try {
    const pr = read(path)
    if (!bound(pr) || pr.number !== number) return unknown()
    let files
    try { files = fileList(path, pr.changed_files, read) } catch { files = [] }
    const now = read(path)
    if (!bound(now) || now.number !== number || now.base.ref !== pr.base.ref || now.base.sha !== pr.base.sha
      || now.head.ref !== pr.head.ref || now.head.sha !== pr.head.sha || now.head.repo?.id !== pr.head.repo?.id
      || now.changed_files !== pr.changed_files || now.user?.id !== pr.user?.id) return unknown()
    const result = classify(now, files)
    if (classify(pr, files).scrutiny === 'highest') result.scrutiny = 'highest'
    return result
  } catch {
    return unknown() // Never echo an exception containing provider output.
  }
}

const usage = 'Usage: node scripts/review-pr.mjs [list|NUMBER]'
export function review(args, read = get) {
  const [arg = 'list'] = args
  if (args.length > 1 || (arg !== 'list' && (!/^[1-9]\d*$/.test(arg) || !positive(Number(arg))))) throw Error(usage)
  const numbers = arg === 'list' ? openNumbers(read) : [Number(arg)]
  return numbers.map(number => inspect(number, read))
}

if (import.meta.main) {
  try {
    const results = review(process.argv.slice(2))
    console.log(JSON.stringify(results, null, 2))
    if (results.some(r => !r.filesComplete)) process.exitCode = 2
  } catch (error) {
    console.error(error.message === usage ? usage : 'Open PR list unavailable or unstable. Review incomplete.')
    process.exitCode = 1
  }
}
