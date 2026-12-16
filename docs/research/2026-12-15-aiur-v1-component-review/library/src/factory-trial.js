import {factories,trialLink} from './home/factories.js';

export const trial={
 id:'BO-05.1',parent:'BO-05',tracker:null,link:trialLink,title:'Factory trial',status:'Proposed',
 question:'Can a factory build a verified component faster than a direct agent, and how many tokens does it take?',
 participants:[
  {id:'direct',name:'Direct agent',entry:'Hand the spec to the same coding agent with no factory.'},
  {id:'v1',name:'Aiur V1',entry:'Use the supervised BO-01 path with a frozen runner build. Exclude the component under test.'},
  ...factories.slice(1).map((p,i)=>({id:p.id,name:p.name,repo:p.repo,reference:p.sha,entry:[
   'Submit one local crew manifest with the spec as its task. Use the open-source controller.',
   'Put the spec in a private test issue. Use the reference service with the same worker model.',
   'Attach the spec to one test bead. Assign it to a clean rig under the same worker limits.'
  ][i]}))
 ],
 specimens:[
  {ticket:'BO-20',language:'TypeScript',spec:'Implement chooseRoute(request, routes) as a pure function. A route must reach the target with permission, the required delivery guarantees and a reply path. Prefer a qualifying native route, then a bridge. Break ties by input order. Return the chosen ID or unavailable. If submission is uncertain, return reconcile with the original attempt ID and never send.',
   checks:'Two valid routes, wrong target, missing permission, no return path, bridge fallback, no eligible route and a lost acknowledgement. Confirm no side effects.',
   use:'Run the selected implementation in shadow mode against recorded BO-50 Message Delivery decisions. Verify that a late reply never triggers a second send.'},
  {ticket:'BO-14',language:'Rust',spec:'Implement review_action(revision, findings, approval, threshold) as a pure function. Severity runs from 1 to 5. Ignore findings from older revisions. Invalid input requires human review. An open finding at or above threshold requires human review. Lesser open findings return fix. With none open, return ready only for approval of this revision, otherwise request_review. Return the reason with the action. Never merge.',
   checks:'At and below threshold, mixed severities, resolved and stale findings, obsolete approval, invalid severity or threshold and a clean current approval. No repository writes.',
   use:'Replay the selected implementation against sanitized BO-11 Merge Queue decisions before enabling any live gate. A stale approval must never advance work.'}
 ],
 repeats:3,
 protocol:[
  ['Before dispatch','After scope and spend approval, freeze one language-specific spec per ticket, public examples, toolchain, dependency lock, empty starter commit and hidden verifier. Each participant gets identical bytes, fixtures and output requirements. Only the launch instructions differ.'],
  ['Fresh start','Use separate private scratch repos, isolated trackers, fresh sessions and empty caches. No previous Aiur implementation, shared branches, cross-run memory, other submissions, live PRs or publishing. Keep the verifier outside the writable workspace.'],
  ['Equal resources','Pin model build, effort floor and actual effort, worker limit, host image, permissions, account conditions, time and token caps. Include the coordinator and reviewers in the allowance. If a factory cannot match these controls, report it separately. Never silently swap models.'],
  ['Run order','Randomize the order within each ticket and round before starting. Rotate first place, use equivalent idle hosts and avoid competing for one quota window. Run one block per ticket first. If the protocol changes, discard that calibration from the scored sample and record why. Repeat unchanged to three rounds.'],
  ['Clock and pass rule','Start when the spec is released, before intake. Count setup, queueing, retries, tests, review, fixes and human wait through the first independently verified commit. Require the clean build, public and hidden tests, no scope violations and blind review. At the deadline record a miss. Keep later integration and time to merge separate.'],
  ['Count every token','Aggregate unique provider events for planning, workers, tools that call a model, reviewers and retries. Use input including cached reads plus output including reasoning, each once. Store cached reads as a subset. Deduplicate cumulative updates by run, attempt and event. Missing or estimated counts stay unknown.'],
  ['Read the result','Pair by ticket and round. Show pass counts including failures, median elapsed time on rounds all five passed, and total measured tokens divided by verified builds across complete rounds, failures included. Incomplete usage suppresses the comparison. Report retries and human minutes. Three rounds are exploratory. No overall winner or speed claim.'],
  ['Use the work','Review anonymized patches for correctness, simplicity, dependencies and maintainability. After approval, integrate at most one implementation per ticket, archive alternatives and check the downstream consumer. Keep the direct path if Aiur adds delay. Retest any improvement against fresh tasks.']
 ],
 evidence:'BO-05 owns assignment and verdicts. Start with raw runner receipts. BO-22 reconciles usage, BO-33 displays results and BO-61 checks uncertainty later. Those tools are consumers of the trial, never prerequisites.',
 acceptance:'Use identical fresh starts and hidden checks for the two BO-05.1 specimens. Report time, token coverage, failed builds and human help against direct execution. Record the chosen patch and downstream replay or explain why none was adopted.'
};

export function worksheet(){
 const pins=Object.fromEntries(trial.participants.map(p=>[p.id,p.reference||'']));
 const revisions=Object.fromEntries(trial.specimens.map(s=>[s.ticket,{spec_hash:'',starter_sha:'',verifier_hash:''}]));
 const runs=trial.specimens.flatMap(({ticket})=>Array.from({length:trial.repeats},(_,i)=>trial.participants.map(({id})=>({
  ticket,round:i+1,participant:id,status:'pending',elapsed_ms:null,input_tokens:null,cached_input_tokens:null,output_tokens:null,retries:null,human_ms:null,receipt:''
 }))).flat());
 return {format:'aiur-factory-trial/1',study:trial,controls:{model_build:'',effort:'',host_image:'',worker_limit:null,deadline_ms:null,token_cap:null,permissions:'',pins,revisions},runs};
}

const whole=n=>Number.isSafeInteger(n)&&n>=0;
const filled=x=>typeof x==='string'&&x.trim().length>0;
const median=values=>{
 if(!values.length)return null;
 const sorted=[...values].sort((a,b)=>a-b);
 return (sorted[Math.floor((sorted.length-1)/2)]+sorted[Math.floor(sorted.length/2)])/2;
};
export function analyze(input){
 const template=worksheet(),c=input?.controls;
 if(input?.format!==template.format||!Array.isArray(input.runs)||input.runs.length!==template.runs.length)throw Error('Start with the exported worksheet and keep one row per assignment.');
 if(input.study?.id!==trial.id||input.study?.specimens?.length!==trial.specimens.length||trial.specimens.some((s,i)=>input.study.specimens[i]?.spec!==s.spec||input.study.specimens[i]?.ticket!==s.ticket))throw Error('Use the same task descriptions as this version of the trial.');
 const key=r=>[r.ticket,r.round,r.participant].join('/');
 const expected=new Set(template.runs.map(key)),receipts=new Set();
 const runs=new Map();
 for(const r of input.runs){
  if(!r||!whole(r.round)||!filled(r.participant)||!filled(r.ticket)||!expected.delete(key(r)))throw Error('Duplicate or unknown assignment. Check ticket, round and participant.');
  if(r.status==='pending')continue;
  if(!['pass','failed','timeout','stopped'].includes(r.status)||!whole(r.elapsed_ms)||!r.elapsed_ms||!whole(r.retries)||!whole(r.human_ms)||r.human_ms>r.elapsed_ms||!filled(r.receipt)||receipts.has(r.receipt))
   throw Error('Each finished assignment needs a valid outcome, elapsed time, retries, human time and unique receipt.');
  if(![r.input_tokens,r.output_tokens,r.cached_input_tokens].every(v=>v===null||whole(v))||(r.cached_input_tokens!==null&&(r.input_tokens===null||r.cached_input_tokens>r.input_tokens)))throw Error('Use whole token counts or null. Cached reads must be included in input.');
  const tokens=r.input_tokens===null||r.output_tokens===null?null:r.input_tokens+r.output_tokens;
  if(r.status==='pass'&&(r.elapsed_ms>c?.deadline_ms||tokens!==null&&tokens>c?.token_cap))throw Error('An over-budget run must be recorded as a miss.');
  receipts.add(r.receipt);runs.set(key(r),{...r,tokens});
 }
 if(runs.size&&(![c?.model_build,c?.effort,c?.host_image,c?.permissions,...trial.participants.map(p=>c?.pins?.[p.id]),...trial.specimens.flatMap(s=>['spec_hash','starter_sha','verifier_hash'].map(k=>c?.revisions?.[s.ticket]?.[k]))].every(filled)||![c?.worker_limit,c?.deadline_ms,c?.token_cap].every(n=>whole(n)&&n>0)))throw Error('Fill in all common controls, factory versions and frozen specimen hashes before loading results.');
 return trial.specimens.map(({ticket})=>{
  const blocks=Array.from({length:trial.repeats},(_,i)=>trial.participants.map(p=>runs.get(ticket+'/'+(i+1)+'/'+p.id)));
  const complete=blocks.filter(b=>b.every(Boolean)),paired=complete.filter(b=>b.every(r=>r.status==='pass'));
  const metered=complete.length>0&&complete.every(b=>b.every(r=>r.tokens!==null));
  return {ticket,recorded:blocks.flat().filter(Boolean).length,complete:complete.length,paired:paired.length,metered,
   rows:trial.participants.map(({name},index)=>{
    const samples=complete.map(b=>b[index]),passes=samples.filter(r=>r.status==='pass').length;
    const sum=k=>samples.reduce((n,r)=>n+r[k],0);
    return {name,passes,time:median(paired.map(b=>b[index].elapsed_ms)),tokens:metered&&passes?sum('tokens')/passes:null,total:metered?sum('tokens'):null,human:sum('human_ms'),retries:sum('retries')};
   })};
 });
}
