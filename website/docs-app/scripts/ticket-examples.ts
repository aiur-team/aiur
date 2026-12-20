import {resolve} from 'node:path'
import {fileURLToPath} from 'node:url'
import {capacityChecks, harnessChecks, impactNotes, loadChecks, loadExamples, methodLabels} from '../../../docs/research/2026-12-15-aiur-v1-component-review/implementation/launch/examples.mts'
import {research} from './audit'

const root=resolve(fileURLToPath(new URL('../../../',import.meta.url)),research,'implementation')
const {tickets,examples}=loadExamples(root)
const {methods,workflows,handoffs}=loadChecks(root,tickets)
const repo='https://github.com/aiur-team/aiur'

function verificationFor(component:string) {
  const units=tickets.filter(t=>t.component===component)
  const method=methods.find(r=>units.some(t=>t.id===r.ticket))!
  const cases=workflows.filter(w=>units.some(t=>t.id===w.ticket))
  const shared=handoffs.filter(w=>units.some(t=>t.id===w.ticket))
  return {units,method,cases,shared}
}

export function verificationText(component:string) {
  const {method,cases,shared}=verificationFor(component)
  return [method.ticket,methodLabels[method.method],method.rule,method.how,method.boundary,
    ...[...cases,...shared].flatMap(c=>[c.ticket,c.check])].join(' ')
}

export function ticketExamples(component:string, escape:(s:string)=>string) {
  const row=examples.find(r=>r.id===component)!
  const where=row.trial ? 'Evaluate at '+row.trial : 'Outside current ticket scope'
  const {units,method,cases,shared}=verificationFor(component)
  const guide=method.method==='Test' ? 'bound-the-repair-loop' : 'formal-verification'
  const cards = units.map(t=>{
    const workflow=cases.find(w=>w.ticket===t.id)
    const handoff=shared.find(w=>w.ticket===t.id)
    const [given,expected]=row.cases[t.id]
    const subject=t.title.split(' — ').slice(1).join(' — ')
    return [
      '<details class="custom-block details"><summary>'+t.id+' · '+escape(subject)+'</summary>',
      '<p><strong>Given</strong> · '+escape(given)+'</p>',
      '<p><strong>Expect</strong> · '+escape(expected)+'</p>',
      ...(harnessChecks[t.id] ? ['<p><a href="'+repo+'/blob/v1/'+research+
        '/implementation/integration/HARNESS.md">Trust boundary</a> · '+escape(harnessChecks[t.id])+'</p>'] : []),
      ...(capacityChecks[t.id] ? ['<p><strong>Capacity check</strong> · '+escape(capacityChecks[t.id])+'</p>'] : []),
      ...(workflow ? ['<p><strong>Workflow example</strong> · '+escape(workflow.check)+'</p>'] : []),
      ...(handoff ? ['<p><strong>Parallel work</strong> · '+escape(handoff.check)+'</p>'] : []),
      '<p><a href="'+repo+'/blob/v1/'+research+'/implementation/components/'+component+'.md#'+
        t.id.toLowerCase()+'">Current spec</a> · <a href="'+repo+'/issues/'+t.tracker+'">Issue #'+t.tracker+
        '</a> · <code>node docs/v1.mts '+t.tracker+'</code></p></details>'
    ].join('\n')
  })
  return [
    '## Verification plan',
    '**Proposed for '+method.ticket+'** · ['+methodLabels[method.method]+'](/v1/verification#'+guide+')',
    ...(method.method==='Test' ? [] : ['Try a direct test first. This is an optional investigation for the rule below.']),
    '<p class="topic-line"><strong>Rule</strong>'+escape(method.rule)+'</p>',
    '<p class="topic-line"><strong>Challenge</strong>'+escape(method.how)+'</p>',
    '<p class="topic-line"><strong>Still to check</strong>'+escape(method.boundary)+'</p>',
    ...(cases.length ? ['[Where a workflow tool helps](/v1/verification#choose-a-workflow-tool) · See the examples for '+cases.map(w=>w.ticket).join(', ')+'.'] : []),
    ...(shared.length ? ['[When parallel work meets](/v1/verification#when-parallel-work-meets) · '+shared.map(w=>w.ticket).join(', ')+'.'] : []),
    '## Ticket examples',
    '**'+where+'** · '+escape(row.decision),
    'These are proposed checks. Use the [agent handoff](/v1/roadmap#start-the-pilot) for the complete brief and check live status before acting.',
    ...(impactNotes[component] ? ['[Ticket impact proposal](/v1/architecture#one-ticket-impact-calculation) · '+escape(impactNotes[component])] : []),
    ...cards
  ].join('\n\n')
}
