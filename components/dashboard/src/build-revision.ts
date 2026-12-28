import type { BuildView } from './build.ts'
import { labelled, node } from './build-dom.ts'
import { count, label, type Saved } from './build-panel.ts'
import { duration } from './build-readings.ts'

type Target = Readonly<{ host:string, project:string, instance:string, generation:string }>
type Revision = Readonly<{
  target: Target
  revision: string | null
  ageMs: number | null
  branch: string | null
  tip: string | null
  status: 'current' | 'behind' | 'ahead' | 'diverged' | 'unknown'
  ahead: number | null
  behind: number | null
}>

/** Authorized Project Runtime result and its visibility deadline. Keep checkout and boot data on the host. */
export type RevisionSample = Saved & { value: Revision | null }

const commit = (s:string|null):s is string =>
  typeof s==='string' && /^(?:[0-9a-f]{40}|[0-9a-f]{64})$/.test(s) && !/^0+$/.test(s)

// V0 main_line_build.ex shows the running commit even when its tracking branch is unavailable.
function comparison({revision,tip,branch,status,ahead,behind}:Revision) {
  if (!commit(revision) || !commit(tip) || tip.length!==revision.length ||
      !branch || !label(branch) || /[\p{Cc}\p{Cf}]/u.test(branch) ||
      ahead===null || behind===null || !count(ahead) || !count(behind)) return
  if (tip===revision) {
    if (status==='current' && ahead===0 && behind===0) return ['Matches '+branch]
    return
  }
  if (status==='behind' && ahead===0 && behind>0) return [behind+' behind '+branch]
  if (status==='ahead' && ahead>0 && behind===0) return [ahead+' ahead of '+branch]
  if (status==='diverged' && ahead>0 && behind>0)
    return ['Diverged from '+branch,ahead+' ahead · '+behind+' behind']
}

/**
 * Bind a held revision to an independently selected Runtime instance. The board's service
 * instance and snapshot generation identify a different resource. Replace this panel on refresh.
 */
export function buildRevision(target:Target, sample:RevisionSample|null) {
  const expected = {...target}
  return (view:BuildView) => {
    if (!sample?.value || !view.accepts(sample.stamp) || !count(sample.expiresAtMs) ||
        sample.expiresAtMs < view.stamp.expiresAtMs || expected.project !== view.stamp.project) return
    const value = sample.value
    for (const field of ['host','project','instance','generation'] as const)
      if (!label(expected[field]) || expected[field] !== value.target?.[field]) return
    const { revision, ageMs } = value
    const group = labelled(node('section','ax-revision'),'Running Aiur revision')
    if (commit(revision)) {
      const head = node('div')
      const age = node('span','',ageMs!==null && count(ageMs) ? duration(ageMs)+' old' : 'Age unknown')
      age.title = 'Build age at snapshot'
      head.append(node('code','','Aiur '+revision.slice(0,8)),age)
      group.append(head)
      const lines = comparison(value)
      group.dataset.state = lines ? value.status : 'unknown'
      for (const line of lines ?? ['Comparison unknown']) group.append(node('div','ax-distance',line))
    } else group.append(node('div','','Revision unknown'))
    if (view.current()) view.root.append(group)
  }
}
