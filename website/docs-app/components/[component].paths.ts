import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { anchor } from '../../../docs/research/2026-12-15-aiur-v1-component-review/implementation/integration/skill-tree.mts'
import { assemble, research, reviewed, revision, source, type Audit } from '../scripts/audit'
import { researchSeparator } from '../scripts/research-copy'
import { ticketExamples } from '../scripts/ticket-examples'
import { providerNotes, khalaSections } from '../../../docs/research/2026-12-15-aiur-v1-component-review/implementation/launch/provider-owners.mts'
import { change, loadOptions, range, describeLanguage, routes as reuseRoutes } from '../../../docs/research/2026-12-17-reuse-options/reuse.mts'

const options = new Map(loadOptions(resolve('../..')).map(r => [r.id, r]))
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
  'BO-26': '/concepts/workspaces', 'BO-34': '/apis/ci-failure-evidence', 'BO-38': '/reference/cli-gateways',
  'BO-40': '/concepts/build-orders',
  'BO-41': '/skills', 'BO-42': '/skills', 'BO-45': '/reference/cli', 'BO-48': '/guide/dashboard-and-telemetry',
  'BO-49': '/khala/quick-start', 'BO-51': '/concepts/conversations', 'BO-52': '/guide/tui',
  'BO-54': '/guide/quick-start', 'BO-56': '/v0/', 'BO-58': '/apis/build-activity', 'BO-59': '/apis/ticket-detail',
  'BO-60': '/guide/conversation-components', 'BO-61': '/reference/experiment-statistics',
  'BO-62': '/reference/configuration-optimizer', 'BO-72': '/apis/elevenlabs',
  'BO-73': '/apis/elevenlabs', 'BO-75': '/guide/executor-voice',
  'BO-69': '/guide/push-relay', 'BO-70': '/guide/mobile', 'BO-74': '/apis/elevenlabs',
  'BO-76': '/guide/stream-deck', 'BO-78': '/concepts/executor'
}

const skillSource = 'https://github.com/aiur-team/aiur/blob/v1/' + research
const voiceAudit = skillSource + '/implementation/integration/VOICE.md'
// Publish only the reviewed settings example and table from the workspace study.
const retentionStudy = readFileSync(resolve('../..', research, 'implementation/integration/RETENTION.md'), 'utf8')
const retention = retentionStudy.match(/### Proposed settings\n([\s\S]*?)\nReject malformed/)
if (!retention || !retention[1].includes('trash_bytes') || /[<>]/.test(retention[1])) throw Error('Review the retention excerpt')
function skillSection(id: string, rows: Audit['directory']['rows'], skills: Audit['skills']) {
  const leaf = skills.get(id)!
  const route = (target: string) => {
    const { name } = skills.get(target)!
    const component = rows.find(r => r.id === target)
    const href = component ? '/components/' + component.slug + '#proposed-skill'
      : skillSource + '/implementation/integration/SKILLS.md#' + anchor(name)
    return '[' + code(name) + '](' + href + ')'
  }
  const shared = leaf.rule ? '<br>[Shared rule ' + code(leaf.rule) +
    '](' + skillSource + '/studies/skills.md#rule-' + leaf.rule + ')' : ''
  const choices = leaf.when?.map(([cue, target]) => '- ' + cue + ' → ' + route(target))
  return [
    '### Proposed skill',
    (id === 'BO-42' ? code('/aiur') + ' or ' : '') + code(leaf.name) + '<br>' + leaf.task + shared,
    choices?.length ? 'Consult another guide only if the question remains open.' + '\n\n' + choices.join('\n') : '',
    '<span class="guide-links">[How to choose a guide](/v1/architecture#sharing-skills) [Installed skills](/skills)</span>'
  ].filter(Boolean).join('\n\n')
}

function gatewayExample(entries: Audit['entries']) {
  const read = (owner: string, capability: string) => {
    const port = entries.find(e => e.summary.id === owner)?.profile.entries.find(p => p.capability === capability)
    if (!port?.cli || port.effect !== 'read') throw Error('Review the gateway example for ' + capability)
    return code(port.cli) + ' (' + code(port.entry) + ')'
  }
  return `### One machine, two projects

In this V1 example, **Studio** is the registered gateway for your workstation. Two copies of Aiur run there. One **instance** serves Open Game Maker and the other serves your website. Each project has its own queue. The instances share a machine budget. If both report one free session, [Host Capacity](/components/host-capacity) can grant that last slot only once.

The [CLI](/components/cli) and [Dashboard](/components/dashboard) display the same authorized facts. Both proposed commands are read-only.

- **Machine details**<br>${read('BO-38', 'machine-gateway')} identifies Studio, the selected instance, the current boot and the operations you can use on this project.
- **[Fleet View](/components/fleet-view)**<br>${read('BO-39', 'fleet-view')} shows Open Game Maker across machines. If Studio’s last report is stale, the terminal and panel show its age. An offline worker may still be busy.

**Pause new game work**<br>Studio rechecks your explicit pause grant for that project and instance. It rejects a changed boot or project revision. [Project Runtime](/components/project-runtime) pauses new work there. Running builds and the website queue continue.

- **Offline before sending**<br>Nothing is queued for reconnect.
- **Lost reply after sending**<br>Look up the original operation key on Studio. Without a receipt, show **unknown**. Never retry on a machine that takes its address.`
}

// Only these selected public fields enter the Markdown or search index.
function render(entry: Audit['entries'][number], { directory: { rows }, entries: catalog, skills }: Audit) {
  const { ticket: t, finding: f, summary: s, group, capabilities, settings, rules } = entry
  const a = t.assessment
  const flow = (ids: string[]) => ids.length ? '<span class="guide-links">' + ids.map(id => {
    const row = rows.find(r => r.id === id)!
    return '[' + row.name + '](/components/' + row.slug + ')'
  }).join(' ') + '</span>' : 'No direct links'
  const evidence = f.evidence.map(ref => '- [' + code(ref) + '](' + source + ref + ')').join('\n')
  const pill = (label: string, value: string) =>
    '<span class="audit-tag" data-state="' + value + '">' + label + ' <b>' + value + '</b></span>'
  const { story, host, level, peers, ports, entries } = entry.profile
  const escape = (value: string) => value.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;')
  const choice = options.get(s.id)!
  const implementation = choice.language
  const [language, shell] = describeLanguage(implementation).split(researchSeparator)
  const [factory, reference] = choice.factory.name.split(researchSeparator)
  const link = (item: { name: string, url: string }) =>
    '<a href="' + escape(item.url).replaceAll('"', '&quot;') + '">' + escape(item.name) + '</a>'
  const attr = (values: string[]) => escape(JSON.stringify(values)).replaceAll("'", '&#39;')
  const line = (label: string, html: string) => '<p class="topic-line"><strong>' + label + '</strong>' + html + '</p>'
  const tokens = (values: string[]) => [...new Set(values)].map(v => '<code>' + escape(v) + '</code>').join(' ')
  const commands = ports.flatMap(p => p.cli ? [p.cli] : [])
  const operations = t.operations ?? []
  const surfaces = [
    line('Dashboard & views', escape(story.dashboard)),
    commands.length ? line('CLI', tokens(commands)) : '',
    operations.length ? line('SDK & HTTP',operations.map(({bindings:b}) =>
      tokens([b.client,b.http])).join('<br>')) : '',
    operations.some(o => o.bindings.mcp) ? line('MCP', tokens(operations.flatMap(o => o.bindings.mcp ? [o.bindings.mcp] : [])) +
      ' ' + routes[t.mcp.route] + '. ' + escape(t.mcp.note)) : '',
    line('Proposed operations', tokens(ports.map(p => p.entry)))
  ].join('\n\n')
  const metrics = (t.measures ?? []).map(m => '**' + code(m.id) + '** (' + m.unit + ')<br>' + m.rule)
  const example = s.id === 'BO-01' ? '<RunnerDiagrams />' : '<SequenceChart component="' + s.id + '" icon="' + s.icon + '" :actors=\'' + attr(story.actors) +
    '\' :messages=\'' + attr(story.messages) + '\' />'
  const runner = s.id === 'BO-01'
  const nested = new Set(['judgment','availability','reuse','evidence'])
  const topic = (key:string, title:string, hint:string, id?:string) =>
    '<details class="'+(nested.has(key) ? 'profile-part' : 'profile-topic')+'" data-section="'+key+'">\n<summary'+(id ? ' id="'+id+'"' : '')+'>'+
      title+'<small>'+escape(hint)+'</small></summary>'
  return `<div v-if="!props.embedded">

# ${s.name}

</div>

<ComponentBrief v-slot="{ select }" :row="byId.get('${s.id}')" :standalone="!props.embedded" @select="emit('select',$event)" @close="emit('close')">

<div class="agent-reference">

${topic('use','How it works', runner ? 'One prompt, one worker, one attempt' : s.category,'standalone-v1-proposal')}

<InterfaceArt id="${s.id}" />

${story.value} ${story.detail}

${s.id==='BO-48' ? 'Add [Conversation Widget](/components/conversation-widget) for optional agent chat. Sending a message leaves any open [Request](/components/request) unanswered. Use its separate control to send a Command.' : ''}

${s.id==='BO-15' ? 'A Request can also come [before the first prototype](/v1/quick-start#when-a-person-needs-to-decide). Show the options and recommend one. When the creator must decide, wait only on the part that needs that choice. Approving a mockup never grants permission to release.\n\n<span class="guide-links">[When to wait and how to set preferences](/v1/architecture#when-to-wait) [Evidence and tests](' + skillSource + '/implementation/integration/REQUEST.md)</span>' : ''}

${example}

${s.id === 'BO-74' ? `### Voice routes

In the V1 proposal, try the host’s native speech first. If it cannot meet the request, [Provider Selection](/components/group-providers) supplies an authorized account and model. Check consent and bind only the requested operation. The first proposed binding, ${code('bindElevenLabs')}, covers dictation, speech or a quota read. The existing ${code('elevenlabs-adapter')} path keeps links and package references stable.

**Offline comparison**<br>Supply a recorded OpenAI Realtime conversation through the host. The listener interrupts after hearing 137 ms. Stop local playback and discard late audio. Send that offset only if the connection supports truncation. Until the remote side confirms, its cancellation status remains unknown. This example requires neither a live account nor a new public connector.

[Speech Transcription](/components/speech-transcription) settles words. [Speech Synthesis](/components/speech-synthesis) owns playback. [Voice Conversation](/components/voice-conversation) handles turns and corrections. A native two-way session can skip the separate speech steps. A provider event cannot issue a [Command](/components/request).

[Review the four proposed checks](${voiceAudit}#check-the-four-existing-assignments)` : ['BO-72','BO-73','BO-75'].includes(s.id)
    ? '[Check the operation in Voice Adapters before sending audio](/components/elevenlabs-adapter#voice-routes)' : ''}

${s.id === 'BO-38' ? gatewayExample(catalog) : ['BO-39','BO-45','BO-48'].includes(s.id)
    ? '[Compare the CLI and Dashboard for two projects on one machine](/components/group-gateway#one-machine-two-projects)' : ''}

${['BO-02','BO-48','BO-58','BO-59'].includes(s.id) ? 'Opening a saved view spends no GitHub quota in the V1 design. Show the age of the last observation. Before a consequential action, check the current revision and permissions independently.\n\n<span class="guide-links">[Dashboard findings](' + skillSource + '/implementation/integration/DASHBOARD-READS.md) [When a cached answer expires](' + skillSource + '/implementation/integration/FRESHNESS.md) [Tools considered](' + skillSource + '/implementation/integration/GITHUB-TOOLS.md)</span>' : ''}

${['BO-08','BO-20','BO-42','BO-60'].includes(s.id) ? '[How to route a question, a message or a change](' + skillSource + '/implementation/integration/INTAKE.md)' : ''}

${['BO-28','BO-30','BO-38','BO-39','BO-33'].includes(s.id) ? '[When a build waits and other work can continue](/v1/architecture#when-a-build-waits)' : ''}

${runner ? '' : '**Try this scenario**<br>'+t.example}

${providerNotes[s.id] ? [
  '### Provider boundary', escape(providerNotes[s.id]),
  '<span class="guide-links">[Compare provider routes](/v1/providers) [Claude App Server](/v1/aiur-claude)' +
    (['BO-49','BO-50','BO-60'].includes(s.id) ? ' [Claude and Khala](/v1/providers#claude-and-khala)' : '') +
    (['BO-01','BO-24'].includes(s.id) ? ' [Google Neon via OpenRouter](/v1/providers#select-neon-explicitly)' : '') + '</span>'
].join('\n\n') : ''}

${khalaSections[s.id] ? '<span class="guide-links">[Khala consumer check](/v1/khala#'+khalaSections[s.id]+') [Upgrade sequence](/v1/khala#upgrade-sequence)</span>' : ''}

${topic('judgment','Who decides',s.balance,'who-decides')}

**Determinism ${level}/5 (${s.balance})**

<Spectrum :level="${level}" />

${story.why}

**Agent judgment**<br>${a.agent}

**Code and native tools**<br>${a.code}

${rules.map(r => '**' + r.question + '** ' + r.rule).join('\n\n')}

[Permissions and ownership](/v1/architecture#ownership)

</details>

</details>

${topic('capabilities','Capabilities',runner ? 'Run, adapt, assign roles' : capabilities.map(c=>c.name).slice(0,2).join(', '),'capabilities')}

${group?.boundary || ''}

${capabilities.map(c => {
    const port = entries.find(p => p.capability === c.id)!
    return '**' + c.name + '** ' + code(c.id) + '\n\n' +
      c.long + '\n\n' + port.reason
  }).join('\n\n')}

</details>

${topic('skills','Skills',s.skill)}

${skillSection(s.id, rows, skills)}

</details>

${topic('interfaces','Interfaces',runner ? 'CLI and Node' : commands[0] || ports[0]?.entry || 'Proposed entry points','interfaces')}

${runner ? 'Agent Runner owns `agent.run`. The [CLI](/components/cli#interfaces) reads its declaration for help and loads the handler only when invoked. [Shared Contracts](/components/shared-contracts#interfaces) checks the declaration. A Node caller can skip the CLI.' : 'These are proposed entry points. Check [current availability](#using-it-today) before trying a command.'}

${runner ? '<RunnerDetails />' : surfaces}

${operations.length ? '### Proposed operations\n\n' + operations.map(({ id, bindings: b, grant }) =>
    '**' + code(id) + '** requires ' + code(grant) + '\n\n- CLI ' + code(b.cli) +
    '\n- **Dashboard** ' + b.dashboard + '\n- **Terminal** ' + b.tui +
    '\n- HTTP ' + code(b.http) + '\n- SDK ' + code(b.client) + (b.mcp ? '\n- MCP ' + code(b.mcp) : '')
  ).join('\n\n') : ''}

[Read the proposed contract in the V1 specification](${skillSource}/implementation/components/${s.id}.md#interfaces)

[How interfaces work](/v1/architecture#interfaces)

</details>

${topic('configuration','Configuration and data',runner ? 'Limits, access and run history' : 'Settings and analytics','configuration-and-data')}

${line('Proposed options', tokens(settings.options) || 'No persistent settings proposed.')}

${settings.example} [Configuration defaults](/v1/architecture#configuration)

**Data ownership**<br>${story.data}

${s.id === 'BO-26' ? `### Workspace retention

In the V1 proposal, Workspace Manager checks ended attempts, picks up missed closures on startup and can run on a schedule or under disk pressure. A standalone caller can request one report without installing a timer.

1. Report eligible moves, early purges, protected paths and reasons. Automatic cleanup requires an explicit choice for this project and host.
2. Confirm the attempt ended, the checkout still belongs to it and the result is safe elsewhere. Preserve live, borrowed, dirty, reopened or uncertain workspaces. A clean Git status can hide ignored renders and unpublished commits.
3. Recheck before each change. Stage recoverable work first. Allow rescue during the grace period and confirm actual free space after a purge.

${retention[1].trim()}

<span class="guide-links">[What V0 does today](/concepts/workspaces#find-missed-workspaces) [Process, evidence and recovery tests](https://github.com/aiur-team/aiur/blob/8615702ef6990535376655d2cb16dca3589f6565/docs/research/2026-12-15-aiur-v1-component-review/implementation/integration/RETENTION.md)</span>
` : ''}

### Project guidance

**${host.label}**<br>${escape(host.preference)}

${escape(host.boundary)}

<span class="guide-links">[How to steer one project](/v1/project-guidance) [Test this boundary](https://github.com/aiur-team/aiur/blob/1874b92167736753919f2ee59cd5448d792f4101/docs/research/2026-12-15-aiur-v1-component-review/implementation/integration/steering/README.md#${s.id.toLowerCase()})</span>

### Analytics

**Suggested measure**<br>${story.metric}

${metrics.length ? 'The plan defines these metrics.\n\n' + metrics.join('\n\n') : 'No named tracking event is specified in this plan.'}

${['BO-11','BO-15','BO-19','BO-33','BO-34','BO-42','BO-62'].includes(s.id)
    ? '[Follow an example from Analytics to a Request](/v1/architecture#from-analytics-to-a-request)' : ''}

</details>

${topic('connections',runner ? 'Runtime connections' : 'Integration and recovery',runner ? 'Callers, optional setup and services' : 'Dependencies and failure cases','integration-graph')}

${runner ? '<GuideRelations :row="byId.get(\'BO-01\')" @select="select" />' : ''}

<div class="audit-flow">

**Test inputs** ${flow(s.dependencies)}

**↓ ${s.name}** is ${s.reviewRank} of ${rows.length} in build order.

**Downstream tests** ${flow(rows.filter(r => r.dependencies.includes(s.id)).map(r => r.id))}

</div>

These links describe integration tests. [Sharing a skill](/v1/architecture#sharing-skills) alone adds no dependency. A standalone consumer supplies only the inputs its operation needs. [Explore dependencies](/components/graph?focus=${s.id}) or [see the build order](/v1/roadmap).

### Failure and recovery

${t.risk} ${a.test}

</details>

${runner ? topic('receipt','Example receipt','Check the answer and exit independently')+'\n\n<RunReceipt />\n\n</details>' : ''}

${topic('verification','Verification and tickets',runner ? 'Four checks for a supervised run' : 'Acceptance checks and examples')}

${ticketExamples(s.id, escape)}

</details>

${topic('research','Implementation and research',f.effort+' effort, '+f.confidence.toLowerCase()+' confidence')}

${topic('availability','Implementation status',f.current+' in V0')}

<div class="audit-strip">${pill('Today', f.current)}${pill('V1', f.ready)}${pill('Effort', f.effort)}${pill('Confidence', f.confidence)}</div>

## Using it today

${s.id === 'BO-74' ? `**Audit scope**<br>The implementation and readiness ratings cover the original ElevenLabs integration. V0’s [Executor voice prototype](/guide/executor-voice#voice-prototype) separately offered ElevenLabs Agents and OpenAI Realtime for two-way speech. Its selector did not expose the separate GPT-Live adapter. The provider tests used doubles. They establish neither live availability nor a price or quality winner.

[V0 provider evidence and test sources](${voiceAudit}#what-v0-implemented)` : ''}

**${f.availability}**<br>${f.works}

Source commands here refer to the [audited V0 checkout](https://github.com/aiur-team/aiur/tree/${revision}). You can read the examples without installing V0.

${f.usage}

${/\baiur (?!team)/i.test(f.usage) ? 'Check your installed help first. Some checkout commands are missing from the stable CLI 0.0.8 package.' : ''}

<span class="guide-links">[V0 documentation](${guides[s.id] ?? '/v0/'}) [Review evidence](#evidence)</span>

</details>

${topic('reuse','Implementation options','Libraries and alternatives','reuse-options')}

In a [V1 checkout](/v1/roadmap#start-the-pilot), run ${code('node docs/v1.mts reuse ' + s.id)} to find prior code, tests and gaps. The lookup prints paths and optional Git commands. It leaves the working tree unchanged.

${['BO-15','BO-23','BO-29','BO-47','BO-48','BO-58','BO-59','BO-60'].includes(s.id) ? '<span class="guide-links">[Dashboard reuse map](' + skillSource + '/implementation/launch/V0-REUSE.md#dashboard) [Compare the shipped view with the package](/v1/roadmap#reuse-without-rebuilding)</span>' : ''}

**Open for review**<br>Both paths keep the [Aiur package wrapper](/v1/architecture#interfaces) for ${code(t.component)} and its product interfaces.

**${language}${shell ? ' (' + shell + ')' : ''}**<br>${escape(implementation.why)}

**Dependency impact**<br>${escape(implementation.deps)}

${implementation.test ? '**Shell check**<br>' + escape(implementation.test) + ' [Language evidence](/v1/architecture#implementation-languages)' : ''}

**Direct build estimate of ${range(choice.direct)} days**<br>${escape(choice.inHouse)}

**Reuse estimate of ${range(choice.reuse)} days**<br>${link(choice.tools[0])}<br>${escape(choice.tools[0].fit)}

**Research suggestion (${choice.route})**<br>${reuseRoutes[choice.route]}.

${escape(choice.prototype)}

**Candidate terms**<br>${escape(choice.tools[0].terms)}

${choice.tools.slice(1).map(tool => '**Also considered** ' + link(tool) + ' (' + escape(tool.terms) + ')<br>' + escape(tool.fit)).join('\n\n')}

<p><strong>Example from ${escape(factory)}</strong><br>${link({ name: reference, url: choice.factory.url })}<br>${escape(choice.factory.lesson)}</p>

**What Aiur owns**<br>${escape(choice.retain)}

**Keep or replace**<br>${escape(choice.exit)}

${choice.removal ? '**Later removal**<br>Add ' + range(choice.removal.days) + ' engineering days if replaced. Low confidence. ' + escape(choice.removal.plan) : ''}

**Estimated days saved**<br>${change(choice)} at the low and high estimates (${choice.confidence.toLowerCase()} confidence). ${escape(choice.basis)}

These figures compare the first listed alternative with the same small task in-house. They cover less work than the full component audit. [Compare all alternatives and read the estimate definitions](/v1/roadmap#reuse-options).

</details>

${topic('evidence','Research and estimates','Evidence, comparisons and risks')}

## Factory comparisons

${peers.map(p => '**[' + p.project + '](' + p.url + ')** (' + p.action + ')' + '\n\n' + p.lesson).join('\n\n')}

[Compare factories and trial methods](/v1/benchmark)

## What remains

**Audit suggestion (${f.approach})**<br>${f.gap}

**Reuse**<br>${f.reuse}

**Alternative**<br>${a.retirement}

**Remaining ${f.effort}${f.days ? ' (' + f.days.join('–') + ' engineering days)' : ''}**<br>**Full rewrite ${f.full}**<br>${f.estimate}

**Risk and assumptions**<br>${f.risk}

**Acceptance test**<br>${f.test}

<span class="guide-links">[Estimate definitions](/v1/roadmap#estimates) [Implementation matrix](/components/matrix)</span>

## Evidence

Reviewed ${reviewed} at [${revision.slice(0, 7)}](https://github.com/aiur-team/aiur/commit/${revision}).

${f.verification}

${evidence}

### Research priorities

**Lead method**<br>${entry.leads[0]}. ${entry.question}

${entry.leads.length > 1 ? '**Also check**\n\n- ' + entry.leads.slice(1).join('\n- ') : ''}

<span class="guide-links">[Original proposal](${source + research}/${entry.proposal}) [Research question](${source + research}/${entry.study})</span>

</details>

</details>

</div>

</ComponentBrief>
`
}

export default {
  paths() {
    const audit = assemble(resolve('../..'))
    return audit.entries.map(entry => ({
      params: { component: entry.summary.slug },
      content: render(entry, audit)
    }))
  }
}
