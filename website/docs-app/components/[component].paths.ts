import { resolve } from 'node:path'
import { anchor, skillTree } from '../../../docs/research/2026-12-15-aiur-v1-component-review/implementation/integration/skill-tree.mts'
import { assemble, research, reviewed, revision, source, type Audit } from '../scripts/audit'

const tick = String.fromCharCode(96)
const code = (s: string) => tick + s + tick
const routes: Record<string, string> = {
  bound: 'Restricted action', surface: 'Interface only', skill: 'Skill first',
  owner: 'Expose through the owner', later: 'Deferred', pilot: 'Pilot candidate'
}
const guides: Record<string, string> = {
  'BO-02': '/apis/gh-access', 'BO-03': '/apis/github', 'BO-07': '/reference/configuration-tracker',
  'BO-09': '/concepts/ticket-lifecycle', 'BO-10': '/reference/pr-checks', 'BO-11': '/reference/merge-policy',
  'BO-14': '/reference/merge-policy', 'BO-15': '/guide/embedded-commands', 'BO-16': '/concepts/message-bus',
  'BO-17': '/apis/github-webhooks', 'BO-19': '/concepts/workflows', 'BO-21': '/reference/configuration',
  'BO-26': '/concepts/workspaces', 'BO-34': '/apis/ci-failure-evidence', 'BO-40': '/concepts/build-orders',
  'BO-41': '/skills', 'BO-42': '/skills', 'BO-45': '/reference/cli', 'BO-48': '/guide/dashboard-and-telemetry',
  'BO-49': '/khala/quick-start', 'BO-51': '/concepts/conversations', 'BO-52': '/guide/tui',
  'BO-54': '/guide/quick-start', 'BO-56': '/', 'BO-58': '/apis/build-activity', 'BO-59': '/apis/ticket-detail',
  'BO-60': '/guide/conversation-components', 'BO-61': '/reference/experiment-statistics',
  'BO-62': '/reference/configuration-optimizer', 'BO-72': '/apis/elevenlabs',
  'BO-73': '/apis/elevenlabs', 'BO-75': '/guide/executor-voice',
  'BO-69': '/guide/push-relay', 'BO-70': '/guide/mobile', 'BO-74': '/apis/elevenlabs',
  'BO-76': '/guide/stream-deck', 'BO-78': '/concepts/executor'
}

const skillSource = 'https://github.com/aiur-team/aiur/blob/8f559419fb8753ba79b6d0b5d38099119b33e909/docs/research/2026-12-15-aiur-v1-component-review'
const skills = new Map(skillTree(resolve('../..', research)).leaves.map(leaf => [leaf.id, leaf]))
function skillSection(id: string, rows: Audit['directory']['rows']) {
  const leaf = skills.get(id)!
  const route = (target: string) => {
    const { name } = skills.get(target)!
    const component = rows.find(r => r.id === target)
    const href = component ? '/components/' + component.slug + '#proposed-skill'
      : skillSource + '/implementation/integration/SKILLS.md#' + anchor(name)
    return '[' + code(name) + '](' + href + ')'
  }
  const shared = leaf.rule ? ' · [Shared rule ' + code(leaf.rule) +
    '](' + skillSource + '/studies/skills.md#rule-' + leaf.rule + ')' : ''
  const choices = leaf.when?.map(([cue, target]) => '- ' + cue + ' → ' + route(target))
  return [
    '### Proposed skill',
    (id === 'BO-42' ? code('/aiur') + ' or ' : '') + code(leaf.name) + ' · ' + leaf.task + shared,
    choices?.length ? 'Consult another guide only if the question remains open.' + '\n\n' + choices.join('\n') : '',
    '[How to choose a guide](/v1/architecture#sharing-skills) · [Installed skills](/skills)'
  ].filter(Boolean).join('\n\n')
}

// Only these selected public fields enter the Markdown or search index.
function render(entry: Audit['entries'][number], { rows }: Audit['directory']) {
  const { ticket: t, finding: f, summary: s, group, capabilities, settings, rules } = entry
  const a = t.assessment
  const flow = (ids: string[]) => ids.map(id => {
    const row = rows.find(r => r.id === id)!
    return '[' + row.name + '](/components/' + row.slug + ')'
  }).join(' · ') || 'No direct links'
  const evidence = f.evidence.map(ref => '- [' + code(ref) + '](' + source + ref + ')').join('\n')
  const pill = (label: string, value: string) =>
    '<span class="audit-tag" data-state="' + value + '">' + label + ' <b>' + value + '</b></span>'
  return `[All components](/components/) / ${s.category} / ${s.id}

# ${s.name}

<div class="audit-strip">${pill('Today', f.current)}${pill('V1', f.ready)}${pill('Effort', f.effort)}${pill('Confidence', f.confidence)}</div>

**Proposed purpose** · ${s.id === 'BO-15' ? t.why : s.goal + '\n\n' + t.why}

## Using it today

**${f.availability}** · ${f.works}

${f.usage}

${/\baiur (?!team)/i.test(f.usage) ? 'Check your installed help first. Some checkout commands are missing from the stable CLI 0.0.8 package.' : ''}

${guides[s.id] ? '[Current documentation](' + guides[s.id] + ') · ' : ''}[Review evidence](#evidence)

## Standalone V1 proposal

${group?.boundary ?? capabilities[0].long}

**Example** · ${t.example}

**Configuration** · ${settings.options.join(' · ') || 'No persistent settings proposed'}. ${settings.example} [How defaults work](/v1/architecture#configuration).

**MCP** · ${routes[t.mcp.route]}. ${t.mcp.note} [Interface rules](/v1/architecture#interfaces).

${t.operations ? '### Proposed operations\n\nThese bindings describe the V1 contract. Check the installed version before using them.\n\n' +
  t.operations.map(({ id, bindings: b, grant }) => '**' + code(id) + '** · Requires ' + code(grant) +
    '\n\n- CLI ' + code(b.cli) + '\n- HTTP ' + code(b.http) + '\n- SDK ' + code(b.client) +
    (b.mcp ? '\n- MCP ' + code(b.mcp) : '')).join('\n\n') : ''}

${skillSection(s.id, rows)}

### Capabilities

${group?.reason || ''}

${capabilities.map(c => '**' + c.name + '** · ' + code(c.id) + '\n\n' + (group ? c.long + '\n\n' : '') + c.guide).join('\n\n')}

## Integration graph

<div class="audit-flow">

**Test inputs** · ${flow(s.dependencies)}

**↓ ${s.name}** · Wave ${s.wave}

**Downstream tests** · ${flow(rows.filter(r => r.dependencies.includes(s.id)).map(r => r.id))}

</div>

These links describe integration tests. [Sharing a skill](/v1/architecture#sharing-skills) alone adds no dependency. A standalone consumer supplies only the inputs its operation needs. [Explore dependencies](/components/graph?focus=${s.id}) · [Build order](/v1/roadmap)

### Who decides

**${s.balance}** · ${a.agent}

${a.code}

${rules.map(r => '**' + r.question + '** ' + r.rule).join('\n\n')}

[Permission and ownership rules](/v1/architecture#ownership)
${['BO-11', 'BO-15', 'BO-19', 'BO-33', 'BO-34', 'BO-42', 'BO-62'].includes(s.id)
    ? '\n[Worked example · From Analytics to a Request](/v1/architecture#from-analytics-to-a-request)\n' : ''}

### Failure and recovery

${t.risk} ${a.test}

${(t.measures ?? []).map(m => '**Measure** · ' + code(m.id) + ' (' + m.unit + '). ' + m.rule).join('\n\n')}

## What remains

**${f.approach}** · ${f.gap}

**Reuse** · ${f.reuse}

**Alternative** · ${a.retirement}

**Remaining ${f.effort}${f.days ? ' (' + f.days.join('–') + ' engineering days)' : ''} · Full rewrite ${f.full}** · ${f.estimate}

**Risk and assumptions** · ${f.risk}

**Acceptance test** · ${f.test}

[Estimate definitions](/v1/roadmap#estimates) · [Implementation matrix](/components/matrix)

## Evidence

Reviewed ${reviewed} at [${revision.slice(0, 7)}](https://github.com/aiur-team/aiur/commit/${revision}).

${f.verification}

${evidence}

### Research priorities

**Lead method** · ${entry.leads[0]}. ${entry.question}

${entry.leads.length > 1 ? '**Also check** · ' + entry.leads.slice(1).join(' · ') : ''}

[Original proposal](${source + research}/${entry.proposal}) · [Research question](${source + research}/${entry.study})
`
}

export default {
  paths() {
    const { entries, directory } = assemble(resolve('../..'))
    return entries.map(entry => ({
      params: { component: entry.summary.slug },
      content: render(entry, directory)
    }))
  }
}
