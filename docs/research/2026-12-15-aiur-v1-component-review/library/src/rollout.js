// Rank by when a change first becomes useful. A milestone is a view, never a runtime dependency.
export const stages=[
 {
  key:'handoff',title:'First handoff',ids:[1,3,4,20,49,50,12,5],
  goal:'Recover one delegated run without chasing it in chat.',
  start:'Run one supervised V1 task in a clean workspace. Close the initiating session and recover the same result. Use that runner on the next V1 component immediately.',
  parallel:'Start the runner, the claim race and the message delivery probes separately. Capture the direct baseline and check ownership on the first change. Validate the existing Khala packages before considering a rewrite.',
  prove:'Drop the reply after acceptance, switch login, mute the channel and reconnect. Require one owner, one launch and one recorded result. A chat receipt alone cannot pass.',
  fallback:'Keep the direct launcher. Reconcile a missing result by run ID before allowing another attempt.',
  pilot:[1],goalIds:[3,50]
 },
 {
  key:'coordinate',title:'One coordinator',ids:[2,7,8,9,19,15,78,16,17,18],
  goal:'Give one agent a goal and let it recover the work.',
  start:'Drive a V1 change from intake through a reviewed PR. Run its checks in parallel. Use the current approved merge path and close only after observing the merge. Keep OGM on its own workflow.',
  parallel:'Prototype the transition rules from fixtures while the tracker, workflow and decision operations take shape. Start with a coordinating skill in a normal session. Add durable listeners after manual replay works.',
  prove:'Replay the same comment and delayed CI result, then kill the coordinator. Recover the existing PR, open a Request for the current revision, receive one Command and continue unrelated work. Finish with and without a coordinator.',
  fallback:'Disable new wakes and let the assigned worker finish. A human or a new session can request the same next action.',
  pilot:[8,9,19],goalIds:[78,17,18]
 },
 {
  key:'allocation',title:'Resource split',ids:[28,23,22,29,25,30,24,21],
  goal:'Reserve weekly allowance separately from machine time.',
  start:'Replay an OGM and V1 backlog against the same two accounts on two machines. Show the next eligible job, its limiting resource and when it can run. Preview changes before enforcement.',
  parallel:'Build account readings and local capacity probes independently. Replay OGM usage fixtures now. Compare the proposed placement with actual direct assignments while keeping the existing launchers.',
  prove:'Race both hosts for the last allowance, lower a share midweek and cross a reset. Count commitments once. Idle CPU can be lent without moving a single unit of protected provider quota.',
  fallback:'Return to explicit assignments within the last verified limits. Hold disputed or unmeasurable automatic spend. Keep local reporting available.',
  pilot:[29,23,28],goalIds:[24,30,21]
 },
 {
  key:'dispatch',title:'Two machines',ids:[13,26,37,38,31,32,39,27,40,53],
  goal:'Keep the PC and NUC busy from one conversation.',
  start:'First run two isolated projects on one host. Then prove the same claim and limits from both hosts. Add each cloud route independently after it passes a real acceptance and result check.',
  parallel:'Begin workspace and sandbox tests in the first batch. In parallel, record host capacity, test a provider without a local CLI and prepare the gateway outage fixtures. Prewarm only where cold starts cost time.',
  prove:'Run a 30-minute contention test. Disconnect each host, pause one project and remove the coordinator. Require zero duplicate starts, stale publications and cap violations. The healthy project must continue.',
  fallback:'Pause new remote starts, drain or reconcile in-flight claims and continue eligible work on one machine. A disconnected peer has unknown capacity.',
  pilot:[37,38],goalIds:[39,30,50,78,24]
 },
 {
  key:'adopt',title:'OGM migration',ids:[33,61,14,6,10,11,34,35,36,44,43,45,47,48],
  goal:'Move one OGM operation at a time and measure the difference.',
  start:'Start read-only usage comparisons as soon as the ledger works. After the Aiur pilot passes, opt one OGM job into V1 launch. Move ticket handling, placement, reviews and merge authority in separate steps.',
  parallel:'Keep OGM product decisions flowing through its existing review channel. Prepare the consumer import map, direct control samples, rollback switch and visual comparisons while V1 is being built.',
  prove:'Compare matched tasks through verified merge. Require no added duplicate work or missed reviews, no slower median or tail, and fewer manual rescues. Prove a clean OGM install without legacy Aiur before retiring the final dependency.',
  fallback:'Stop intake for the affected operation. Reconcile accepted work before switching its single writer back to the direct OGM path. Keep other successful integrations.',
  pilot:[22],goalIds:[5,33,61,11,48]
 },
 {
  key:'extend',title:'Wider library',ids:[41,42,46,52,58,59,60,54,56,57,51,55,62,63,64,65,66,67,68,69,70,71,72,73,74,75,76,77],
  goal:'Expand only where a component beats the direct workflow.',
  start:'Package proven operations for other projects. Move an interface up when a real consumer needs it. The library-wide test verdict comes last.',
  parallel:'Work on independent host bindings and release paths against pinned fixtures. Keep tests in every component from its first change.',
  prove:'Demonstrate a standalone install, a composed factory and a themed OGM consumer. Exercise the same operation through multiple clients. Retire redundant implementation when native support catches up.',
  fallback:'Revert the affected package alone. Unavailable optional clients must leave direct operations usable.',
  pilot:[41,42],goalIds:[77]
 }
];

export const protocols=[
 ['Scope and dispatch','Review component notes, freeze the approved revision, then resolve overlapping writers and interfaces. Each handoff needs its ticket ID, pinned contract, allowed files, fixtures, acceptance command, direct baseline, stop conditions and rollback. Use fresh Rust and TypeScript workspaces. No V0 compatibility layer.'],
 ['First parallel batch','Start the supervised runner, competing claims, route probes and baseline capture independently. Use extra verified capacity for isolation, workspace and host probes. Give each writer a separate worktree. One integrator owns shared schemas and lockfiles. Release a dependent task as soon as its inputs pass.'],
 ['One agent, optional','Use a normal agent session as the command center. Prefer a working native delegation route, then an authorized cross-account bridge. A messaging bridge cannot make a non-launchable worker available. Probe launch, result retrieval, wake and cancellation independently for every host, account and current session.'],
 ['Lost messages','Record the dispatch key before sending. Track accepted, running and terminal receipts separately from chat. On silence, query the run owner. Respect mute, verify the new login and channel grant, reload unread IDs and reconcile before retry. Active polling is eligible only while the client can actually poll.'],
 ['Adjustable transitions','Ticket Handling derives one next action from GitHub facts and the current claim. A versioned project workflow selects optional steps, dependencies, review thresholds and waits. Dry-run a revision over saved events. Pin in-flight attempts until an explicit migration. Only evidence for the current revision can release a gate.'],
 ['When to interrupt','Batch routine Aiur findings into a checkpoint. Send one Request card for a material design conflict, a spending increase, an irreversible change or a failed safety check. Show alternatives, a recommendation and the affected revision. Prioritize OGM product reviews. Only affected work waits.'],
 ['What counts as faster','Before adoption, record comparable direct tasks by repo, size, task type, effort floor and available resources. Compare verified merges per operator hour, request-to-merge p50 and p90, ready-but-idle minutes, interventions, review latency, retries and provider usage per verified outcome. Include unfinished runs and separate waiting on the reviewer. Show sample sizes and uncertainty. Hold expansion on insufficient evidence.']
];
export const transitionCases=[
 ['Request','Search open and merged work, active scopes and prior answers. Extend a match once.','Intake'],
 ['Ready','Check the current revision, dependency proof and budget. Acquire one claim before launching.','Work Claims'],
 ['Running','Persist one attempt and terminal result. On reconnect, inspect it before any retry.','Agent Runner'],
 ['Review','CI and review events refer to the same head. Changes resume the existing PR. A human decision pauses its step only.','Ticket Handling'],
 ['Merged','Verify the target revision on GitHub, close the work once and release reservations. A successful process exit is insufficient.','Issue Tracker']
];

export const rolloutChecks={
 1:'First cut. Launch one supervised child with an explicit workspace, model, minimum effort, limits and isolation. Save a terminal marker, events and final output under one run ID. Kill the parent, recover by ID and compare with direct execution. Exclude ticket rules and the daemon.',
 3:'One authoritative lease per repository and work key across all participating hosts. Include manual lanes. Renew and fence by generation. On lost contact, hold contested starts and revalidate before publishing. Never use a chat acknowledgement as the lease.',
 4:'Pin only the shapes needed by the first consumers. Share examples for run, attempt, claim generation, revision and observation time. Keep a single contract editor and run Rust and TypeScript consumers against the same fixtures.',
 5:'Capture a direct baseline before the first trial. Keep historical reports separate from the control group. Compare Aiur and OGM independently, include failed and unfinished requests and separate operator wait from worker delay.',
 8:'Before creating or picking up work, check prior requests, overlapping scopes, active owners and decision receipts. Add scope to an existing request once. Test a repeated request from a different machine.',
 9:'Dry-run the next action against a pinned transition policy. Replay a duplicate review, late CI for the previous commit, a closed worker with an open PR and a lost merge response. Reattach before retry. Never use labels as a second journal.',
 12:'Check every V1 and OGM trial for duplicate capabilities, growing adapter policy, import cycles and unnecessary dependencies. Compare the smallest direct implementation. Budget exceptions need a reason and an owner.',
 15:'Keep OGM product reviews prominent. Batch routine Aiur updates. An answer is valid only for the selected revision. Neither a message nor a review note grants execution permission.',
 16:'Durable dispatch facts survive a missing subscriber. Recover by cursor and unique event ID after restart. Keep chat contents outside the work journal.',
 18:'Run listeners in observation mode first. Deliver the same event twice and race the coordinator. The same idempotency key must resolve to one action.',
 19:'Make review, tests and optional design steps project-configurable. Preview a change to one transition, reject a cycle, pin active work to its revision and roll back future starts without rewriting tickets.',
 20:'Probe each account and session for native messaging, launch, result reads, cancellation and wake separately. Treat a turn-only route as unavailable for unattended work. Explain the fallback and prevent duplicate sends.',
 21:'Compose only installed settings. Show the effective allocation policy and source revision for each project. Lowering a global limit bounds all overrides. Keep operator intent in Build Queue.',
 22:'Replay sanitized OGM budget fixtures read-only. Attribute each event to the repository, initiative, account, window, attempt and run once. Show unattributed usage. Exclude estimated API-equivalent costs from cash totals.',
 23:'Key provider readings by stable account and actual reset period. One account seen on two hosts is one pool. Show short windows, weekly windows, credits, freshness and reset separately. Missing remains unknown.',
 24:'Use only approved accounts and permitted effort. A boost requires forecast surplus after every reservation and protected share. Never lower the task floor, borrow paid credits implicitly or treat a login switch as a reset.',
 25:'Reserve against the current initiative and account window atomically before remote admission. Replaying the same key returns the same reservation. Settle actuals once, reconcile uncertain stops, and reject over-cap, wrong-window or stale-revision requests.',
 26:'Check out the intended revision into a separate worktree for each active writer. Verify that pausing or deleting one workspace cannot interrupt another project.',
 28:'Measure CPU, memory, disk and process headroom per host. Bound concurrent starts by the scarcest resource. A project’s relative weight cannot override a physical limit.',
 29:'Edit weekly shares per provider pool independently from the machine-time target. Preview both projects before committing one revision. Show applied, pending and stale peers. Existing reservations count after an edit.',
 30:'Rank eligible work by ready dependencies, explicit holds and urgency, then weighted service already received across fresh peers. Check the claim and allowance reservation again at launch. Lend spare compute only to a funded task. No extra provider entitlement.',
 33:'Compare matched Aiur and OGM cohorts. Include completion coverage, waiting with eligible work, operator interruptions and redelivery. Measure review decision to agent consumption separately from time to visible result.',
 37:'Run OGM and V1 side by side with separate worktrees, settings, histories and pauses. A host has one capacity ceiling. Fault one repository and require the other to continue.',
 38:'Verify the PC and NUC independently and together. Publish last contact, capacity and permitted operations. Reconcile command receipts after a lost reply. Treat hosted sessions as capability-based destinations, never assumed gateways.',
 39:'Show both projects across fresh and stale hosts. Embed the owners’ allocation editor and account meters. Compare requested shares, time actually used, unassigned work and the reason for each hold. Link the current policy revision.',
 48:'Update the dashboard Allocation canvas through BO-48.1. Show machine time and weekly account budgets separately. Compare before and after on desktop and phone. Open a visual Request for sign-off before shipping.',
 49:'Test the existing Khala listener library and supported transports first. Preserve authorized audiences and explicit quiet modes. A new login must revalidate identity, channel and subscription before receiving any previous work.',
 50:'Cut connectivity after send and after delivery. Distinguish a quiet channel, a stopped listener, an unsupported wake and an unknown result. Recheck identity and retrieve missed IDs without repeating a consumed action.',
 77:'Record OGM’s V0 imports, callers, runtime dependencies and write owners. Prove the last cutover with no V0 checkout, daemon or compatibility service. Rehearse rollback to the verified direct path and link the before/after evidence.',
 78:'Start as a thin coordinator skill. Ask one session to delegate, inspect, pause and resume. Switch provider or login, reconcile in-flight work from the owners and prove progress with the coordinator absent.'
};
