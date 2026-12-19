import {resolve} from 'node:path'
import {capacityChecks, impactNotes, loadExamples} from '../../../docs/research/2026-12-15-aiur-v1-component-review/implementation/launch/examples.mts'
import {research} from './audit'

const {tickets,examples}=loadExamples(resolve('../..',research,'implementation'))
const repo='https://github.com/aiur-team/aiur'

export function ticketExamples(component:string, escape:(s:string)=>string) {
  const row=examples.find(r=>r.id===component)!
  const where=row.trial ? 'Evaluate at '+row.trial : 'Outside current ticket scope'
  const cards = tickets.filter(t=>t.component===component).map(t=>{
    const [given,expected]=row.cases[t.id]
    const subject=t.title.split(' — ').slice(1).join(' — ')
    return [
      '<details class="custom-block details"><summary>'+t.id+' · '+escape(subject)+'</summary>',
      '<p><strong>Given</strong> · '+escape(given)+'</p>',
      '<p><strong>Expect</strong> · '+escape(expected)+'</p>',
      ...(capacityChecks[t.id] ? ['<p><strong>Capacity check</strong> · '+escape(capacityChecks[t.id])+'</p>'] : []),
      '<p><a href="'+repo+'/issues/'+t.tracker+'">Issue #'+t.tracker+
        '</a> · <code>node docs/v1.mts '+t.tracker+'</code></p></details>'
    ].join('\n')
  })
  return [
    '## Ticket examples',
    '**'+where+'** · '+escape(row.decision),
    'These are proposed checks. Use the [agent handoff](/v1/roadmap#start-the-pilot) for the complete brief and check live status before acting.',
    ...(impactNotes[component] ? ['[Ticket impact proposal](/v1/architecture#one-ticket-impact-calculation) · '+escape(impactNotes[component])] : []),
    ...cards
  ].join('\n\n')
}
