// Sample runs only. See website/docs-app/.vitepress/theme/components/lifecycle-data.ts
// for the event vocabulary. The listener assignments are the proposed V1 design.
export const phases=['Claim','Build','PR','Review','Checks','Merge'];
const cases=[
 {n:142,title:'Add dark mode',worker:'Pip',reviewer:'Nova',start:5,delay:8500,rework:true,
  work:'saved the theme preference',problem:'a white flash on reload',change:'applied the theme before paint'},
 {n:143,title:'Cache build assets',worker:'Ari',reviewer:'Sage',start:1,delay:5600,rework:false,
  work:'keyed the cache by lockfile',problem:'a stale cache after a runtime update',change:'added the runtime to the cache key'},
 {n:144,title:'Fix search on mobile',worker:'Nova',reviewer:'Ari',start:6,delay:7200,rework:false,
  work:'fixed focus after opening search',problem:'a hidden input on small screens',change:'kept the input above the keyboard'},
 {n:145,title:'Export usage by repo',worker:'Sage',reviewer:'Pip',start:0,delay:6400,rework:true,
  work:'grouped usage by repository',problem:'a missing time zone in the export',change:'added UTC timestamps to the export'}
];
export const tickets=()=>cases.map(item=>({...item,i:item.start,elapsed:0,events:journey(item)}));
export function journey({n,worker:w,reviewer:r,work,change,problem,rework}){

 const repo='repository-mirror',runner='group-runner',trigger='group-triggers';
 const list=[];
 function step(phase,state,actor,source,topic,target,line,why){
  list.push({phase,state,actor,source,topic:'ticket.'+n+'.'+topic,target,line,why});
 }
 step(0,'Claimed',w,runner,'agent.phase.work.start','group-telemetry',
  `${w} started in a ready workspace.`,
  `Work Claims gives ${w} one checkout. A second machine sees the claim and skips this ticket.`);
 step(1,'Building',w,runner,'agent.progress','build-activity-board',
  `${w} ${work}.`,
  'A progress event updates the board without calling another model or interrupting the worker.');
 step(1,'Tested',w,runner,'agent.progress.checkin','group-telemetry',
  `${w} reported passing local tests.`,
  'The test result joins the run record. The reviewer can see what ran without asking the author.');
 step(2,'PR open',w,repo,'pr.opened','group-tickets',
  `${w} opened a pull request. CI started.`,
  'Ticket Handling links the pull request to this ticket. CI can run while the reviewer reads the change.');
 step(3,'In review',r,repo,'pr.ready_for_review',trigger,
  `A listener started ${r} for review.`,
  `${w} marked the change ready. A trigger sends ${r} the diff once, even if GitHub repeats the event.`);
 if(rework){
  step(3,'Rework',w,repo,'pr.review_comment','message-delivery',
   `${r} requested changes. ${w} resumed.`,
   `${r} flagged ${problem}. The comment wakes ${w} in the original session with the exact line to fix.`);
  step(3,'Recheck',r,repo,'branch.push',trigger,
   `${w} pushed a fix. ${r} resumed.`,
   `${w} ${change}. ${r} reviews the new commit. Earlier checks can’t clear it for merge.`);
 }
 step(4,'Checking',r,runner,'agent.phase.review.end','review-policy',
  `${r} approved the current revision.`,
  'Review Policy checks the recorded decision. The worker can move on while listeners wait for CI.');
 step(5,'In queue','CI',repo,'ci.passed','pr-evidence-check',
  'CI passed. The verified PR joined the queue.',
  'The evidence check matches CI and approval to the same commit before Merge Queue accepts it. An old result can’t clear a new change.');
 step(5,'Merged','Done',repo,'pr.merged','group-tickets',
  'GitHub merged the PR and closed the issue.',
  'Ticket Handling confirms the merge and closure. Build Order can now release work configured to wait for this merge.');
 return list;
}
