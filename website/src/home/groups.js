import {needs} from './needs.js';

// Presentation only. The first member supplies the icon and initial
// example. The tools keep their own commands, providers, diagrams and URLs.
const groups=[
 // Plan
 ['Intake','group-intake'],
 ['Research','research-spike'],
 ['Tickets','group-tickets work-claims group-tracker',
  'Find an issue, claim it and track its progress across machines.'],
 ['Priorities','group-build-order group-queue',
  'Choose what to build next and how much time each project gets.'],
 ['Workflows','group-workflow group-triggers',
  'Start on a schedule or an event, run steps in parallel and pause for review.'],
 ['Scheduler','group-scheduler'],

 // Orchestrate
 ['Runner','group-runner capability-routing',
  'Run an agent with the right tools and follow its progress through to the result.'],
 ['Sandbox','agent-sandbox'],
 ['Workspaces','workspace-manager workspace-prewarming',
  'Give each agent a clean checkout with dependencies ready to use.'],
 ['Gateway','group-gateway host-capacity project-runtime host-actions',
  'Connect one machine, see what fits and run approved jobs on it.'],
 ['Fleet','fleet-view'],
 ['History','group-telemetry run-snapshots conversations',
  'See what an agent did, what it said and where the run stopped.'],
 ['Events','event-journal'],
 ['Executor','executor-fallback'],

 // Ship
 ['Review','pr-evidence-check review-policy main-branch-health',
  'Check a pull request and its target branch, then decide which findings need a person.'],
 ['CI','ci-diagnosis'],
 ['Tests','group-testing group-code-health',
  'Check fresh installs, compare clients and flag duplicate or misplaced code.'],
 ['Merge','merge-queue'],
 ['Release','release-manager release-automation',
  'Publish a version and try it on one machine before a wider rollout.'],

 // Measure
 ['Models','group-providers'],
 ['Usage','group-usage group-quota',
  'Track token costs and check how much allowance remains before the next reset.'],
 ['Budget','spend-limits'],
 ['Analytics','group-delivery'],
 ['Experiments','group-experiments experiment-statistics',
  'Compare runs, include failures and see how much confidence to place in the difference.'],
 ['Optimize','configuration-optimizer'],

 // Message
 ['Chat','group-chat conversation-widget',
  'Share a conversation with people and agents or embed it in your app.'],
 ['Request','request attention-inbox',
  'Find decisions waiting for you and answer an agent’s Request with a Command.'],
 ['Voice','voice-conversation speech-transcription speech-synthesis elevenlabs-adapter',
  'Talk with an agent, turn speech into text or read a reply aloud.'],
 ['Listeners','message-delivery'],
 ['Alerts','incident-alerts notification-rules push-relay',
  'Group repeated failures, choose eligible devices and check send status.'],
 ['Devices','device-pairing stream-deck',
  'Pair a device with a machine and put common actions on physical keys.'],

 // Integrate
 ['CLI','cli'],
 ['Terminal','tui session-launcher',
  'Open a project shell and follow agents and tickets from the terminal.'],
 ['SDK','aiur-sdk'],
 ['Contracts','shared-contracts'],
 ['MCP','mcp-server mcp-builder',
  'Connect an agent to project data or expose an existing lookup as a tool.'],
 ['API','web-api-host'],
 ['Dashboard','dashboard build-activity-board ticket-details',
  'Follow builds, inspect blocked tickets and answer agents in one place.'],
 ['UI','ui-kit'],
 ['Skills','group-discovery group-skills',
  'Find the right guide for an agent and install or update it without losing local edits.'],
 ['Docs','documentation-site'],
 ['Artifacts','artifact-bridge'],
 ['Setup','configuration project-setup',
  'Choose the tools for a project and trace each setting back to its source.'],
 ['GitHub','github-access repository-mirror',
  'Share recent GitHub results across agents and catch up on missed changes.']
];

export function groupDirectory(data){
 const tools=new Map(data.components.map(c=>[c.id,c])),owner=new Map();
 const components=groups.map(([name,ids,description])=>{
  const members=ids.split(' ').map(id=>tools.get(id));
  const lead=members[0];
  for(const member of members)owner.set(member.id,lead.id);
  // Put research with planning and incident alerts with other messages.
  const category=({'research-spike':'plan','incident-alerts':'connect'})[lead.id]??lead.category;
  return {...lead,name,category,members,summary:description??lead.summary};
 });
 // Only build inputs between groups. The final cross-package test checks the
 // assembled factory and would otherwise make nearly every tool point to Tests.
 const graph={},via=new Map();
 for(const {id,members} of components){
  const inputs=new Set();
  for(const member of members){
   if(member.id==='group-testing')continue;
   for(const slug of needs[member.id]??[]){
    const to=owner.get(slug);
    if(to===id||!to)continue;
    inputs.add(to);
    const key=id+'/'+to;
    if(!via.has(key))via.set(key,[]);
    via.get(key).push([member,tools.get(slug)]);
   }
  }
  graph[id]=[...inputs];
 }
 return {...data,components,tools,owner,graph,via};
}
