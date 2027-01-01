// Research examples for the existing owner and its allowed test. These are
// checks with supplied evidence, never an instruction to dispatch.
const guides = {
  response: ['Response scope', 'integration/reviews/40-52.md'],
  child: ['Child result', 'integration/NANOCODE.md'],
  destination: ['Gateway', 'integration/DESTINATIONS.md'],
  studyGateway: ['Gateway replay', 'integration/GATEWAY-STUDY.md'],
  provider: ['Queue provider', 'integration/QUEUE-PROVIDERS.md'],
  landing: ['Landing', 'integration/LANDING.md'],
  handoff: ['Handoff', 'integration/LANDING.md'],
  dispatch: ['Pickup', 'launch/DISPATCH.md'],
  cli: ['Command', 'integration/CLI-SURFACE.md'],
  cloud: ['Cloud fixture', 'launch/CLOUD.md'],
  sessions: ['Sessions', 'launch/SESSIONS.md'],
  code: ['Code lookup', 'integration/CODE-NAVIGATION.md'],
  skills: ['Skill selection', 'integration/SKILLS.md'],
  intake: ['Intake', 'integration/INTAKE.md'],
  trust: ['Security', 'launch/ROLES.md'],
  placement: ['Placement', 'integration/GATEWAYS.md'],
  roles: ['Roles', 'launch/DELEGATION.md'],
  feedback: ['Review', 'integration/OPTIMIZE.md'],
  docs: ['Guides', 'integration/GUIDE-PATHS.md'],
  progress: ['Progress', 'launch/PROGRESS.md'],
  planning: ['Planning', 'launch/PLANNING.md'],
  cycle: ['Review cycle', 'launch/REVIEW-CYCLE.md'],
  post: ['After landing', 'launch/POST-MERGE.md'],
  routing: ['Routing', 'launch/MODEL-REGISTRY.md'],
  updates: ['Updates', 'integration/UPDATES.md'],
  study: ['Study', 'integration/EXPERIMENTS.md']
} as const

export const routeChecks: Record<string, [section: string, check: string, guide?: keyof typeof guides, short?:string]> = {
  'V1-01-A': ['recovery', 'A repeated subscription task reserves once. Changing its bound intent to a hosted API conflicts. Zero launches.'],
  'V1-01-B': ['cloud-launch', 'Withhold content without required role, checkout or upload evidence. Recheck changed specialties. Show remaining time on entry and resume, spend cap and unknown balance. Estimates never extend grants.'],
  'V1-01-C': ['recovery', 'Lose the hosted handle. An empty lookup precedes a delayed start. Repeat with a saved session and lost turn ID. A fresh thread cannot rule out acceptance. Recover the original attempt or report uncertainty. No second turn. A cancel request alone proves no stop.'],
  'V1-01-D': ['recovery', 'Verify original turn and exit. Rehash report bytes. Deny status-only readers file access.'],
  'V1-07-D': ['shared-handoff', 'Recover the original target on a second host after losing the edit reply. An unsupported create leaves a proposal. Incomplete search authorizes no retry.', 'intake'],
  'V1-08-A': ['shared-handoff', 'Keep a finished diagnosis direct. When the work outlives the session, find a matching ticket and current owner before proposing a new one.', 'intake'],
  'V1-08-D': ['shared-handoff', 'Recover the first update elsewhere by key. No duplicate ticket or owner notice.', 'intake'],
  'V1-09-D': ['published-work', 'Before a PR exists, resume the verified branch after confirmed stop and authorized transfer. An unresolved attempt still blocks replacement.'],
  'V1-12-B': ['source-protocol', 'An alias points at another version. Confirm the actual importer and report incomplete coverage. A missing graph edge cannot waive a check.', 'code'],
  'V1-15-C': ['mixed-feedback', 'Reject a stale layout choice. Preserve an unrelated save report. A note retry cannot repeat a Command.', 'intake'],
  'V1-16-B': ['event-delivery', 'A gateway and controller relay the same remote progress event. Append once before fan-out. A changed payload under the same identity conflicts.'],
  'V1-16-C': ['event-delivery', 'Resume a retained subscription on another machine. A missing range or replaced worker requires a scoped snapshot.'],
  'V1-17-C': ['event-delivery', 'A stale PR event follows a force-push. Recheck the current head and blocker before considering the wait ready.'],
  'V1-18-C': ['event-delivery', 'Race a webhook and timer across gateways. One reconsideration. No stale start or new cloud session.'],
  'V1-19-B': ['event-delivery', 'Lose an upstream notification during sleep. Restore the saved wait elsewhere, recheck authority and continue only incomplete steps.'],
  'V1-19-C': ['check-successful-outcomes', 'Check omissions.', 'feedback'],
  'V1-20-A': ['who-can-message-whom', 'Compare native children, independent peers, an owned cross-provider thread and a group. Describe sender, recipient and return requirements separately. Probe permission to launch Claude Code without sending input or starting a worker.'],
  'V1-20-B': ['who-can-message-whom', 'Distinguish one-way Claude cloud messages from replies. A Codex queue receipt cannot prove wake, consumption or control of an unrelated cloud task.'],
  'V1-20-C': ['who-can-message-whom', 'An unsupported operation before send may use an approved Runner handle or Khala. Denied, accepted and uncertain sends produce zero alternate submissions.'],
  'V1-24-A': ['subscription-only', 'Choose the approved Claude or Codex subscription with no API key. Reject a silent change of host, account or payer even for the same model.'],
  'V1-24-B': ['subscription-only', 'Detect an effective billing override, expired sign-in or revoked cloud grant. Preserve the account boundary and explain the missing operation without exposing credentials.'],
  'V1-25-A': ['subscription-only', 'A subscription may spend credits. Unknown overage protection cannot satisfy an included-allowance-only quote for unattended work.'],
  'V1-25-D': ['recovery', 'After an uncertain hosted launch, retain the original reservation. A second caller cannot release it or charge a replacement.'],
  'V1-26-B': ['published-work', 'Verify the fetched object against the intended repository, branch and full commit before setup. A missing or moved ref permits no silent fallback.'],
  'V1-38-A': ['cloud-launch', 'A managed task shares an enrolled machine’s name. Never infer a receiver grant or local capacity from that name.'],
  'V1-49-A': ['who-can-message-whom', 'Direct consent cannot authorize a wider audience. Recheck recipients before offering Khala across providers or machines.'],
  'V1-49-B': ['who-can-message-whom', 'A shared post proves publication only. Preserve sender and message identity after reconnect. Do not resend to a second host.'],
  'V1-50-A': ['event-delivery', 'Exercise Steer, Sync, Async and Mute with active, idle and pull-only targets. A missing operation never increases interruption or spend.'],
  'V1-50-C': ['who-can-message-whom', 'Require the intended recipient attempt and consuming turn. A queued message or terminal echo is insufficient.'],
  'V1-50-D': ['recovery', 'Lose an acknowledgement. Recover from another host or report unknown. No duplicate wake or alternate worker.'],
  'V1-40-A': ['changing-roles', 'Preserve five assignments. A new specialty cannot silently replace an explicit role.', 'roles'],
  'V1-41-A': ['author-once', 'Two guides share a required rule. Keep one copy for both consumers. A user-only prerequisite needs explicit selection. An optional link adds no installation.', 'skills'],
  'V1-42-D': ['verify-this-design', 'Enter directly and through the directory. Load the same required rule once. Leave siblings, external references and optional setup unopened. Report missing instructions. Compare repeated loads and total tokens per verified outcome across resume.', 'skills'],
  'V1-47-D': ['browser-checks', 'Check connector gaps in both hosts after fonts load, labels wrap and sizes change. Keep direction and targets accessible with reduced motion.', 'docs'],
  'V1-54-B': ['subscription-only', 'Preview Claude-only and Codex-only setups without developer keys. Keep an authorized manual handoff available if cloud automation is absent.'],
  'V1-55-A': ['source-protocol', 'Trace one caller to a pinned source. An authorized index may suggest locations. With a stale or unavailable index, use permitted local evidence or record the gap.', 'code'],
  'V1-56-A': ['three-levels', 'Resolve every step against the public catalog. Show one walkthrough per active group. Distinguish a proposed call from a verified release.', 'docs'],
  'V1-56-B': ['runner-example', 'Follow an inspection to its owner without launching work. Open recovery from a lost reply and return to the same walkthrough.', 'docs'],
  'V1-56-D': ['browser-checks', 'Resize both diagram surfaces. Keep all five stage labels visible. Check every endpoint and recovery link.', 'docs'],
  'V1-60-C': ['mixed-feedback', 'Choose a layout and flag a save bug. Lose one reply. Recover both dispositions separately without duplicating a Command or routing private attachments to another owner.', 'intake'],
  'V1-77-C': ['coverage', 'Compare receipt, denial and replay across each advertised route.']
}

// Review only the affected action. Keep the earlier handoff independently reproducible.
export const placementChecks: typeof routeChecks = {
  'V1-10-A': ['review', 'Treat fork artifacts and commands as hostile. Require independently verified evidence.', 'trust'],
  'V1-11-A': ['review', 'A passing external draft with a bot approval stays out of the queue. A new base or head invalidates prior consent.', 'trust'],
  'V1-14-A': ['review', 'A returning donor, familiar handle or contributor badge cannot lower scrutiny. Require the verified human owner for that revision.', 'trust'],
  'V1-30-A': ['choose-a-worker', 'Prefer a native child for a report to its lead. Require direct replies when the creator must reach the worker.', 'roles'],
  'V1-30-C': ['project-affinity', 'Replay two hosted sessions and two physical gateways at 40/30/20/10. Prefer nearby work only on a tie. Expire stale affinity.', 'placement'],
  'V1-30-D': ['choose-a-worker', 'Lose a required capability before dispatch. Recheck the same work. No duplicate worker or allocation charge.', 'roles'],
  'V1-33-B': ['project-affinity', 'Count each occupied slot once across nested agents. Compare equivalent placements on queue time, project share, cost and verified delivery.', 'placement'],
  'V1-51-A': ['ticket-conversation', 'Page two attempts with reused child IDs. Preserve attribution, missing ranges and redaction across a transfer.', 'roles'],
  'V1-51-C': ['ticket-conversation', 'A readable transcript cannot establish direct contact. A reachable worker cannot confer permission to read history.', 'roles'],
  'V1-59-A': ['ticket-conversation', 'Expose history, direct replies, progress and review independently. A later turn alone cannot prove delivery.', 'roles'],
  'V1-59-B': ['ticket-conversation', 'Reject late history from another project with the same ticket number.', 'roles'],
  'V1-59-C': ['ticket-conversation', 'Transfer during review. Preserve the draft and old context. Never redirect a message or approval to a replacement.', 'roles'],
  'V1-62-A': ['native-capability-changes', 'Deduplicate capability proposals.', 'feedback']
}

// Local terminal evidence supplements existing recovery and placement checks.
export const sessionChecks: typeof routeChecks = {
  'V1-01-C': ['reconnect-and-cleanup', 'Close the client. Recover the same attempt and limits. A surviving shell with a missing worker leaves the outcome unknown.', 'sessions'],
  'V1-38-B': ['find-a-session', 'Replay a pause for a discovered agent after its grant changes. Reject the old authority even when the tab name matches. No terminal commands.', 'sessions'],
  'V1-39-A': ['find-a-session', 'Find the same ticket and role on two gateways. Keep distinct attempts and dates. Collapse mirrored reports. No attach.', 'sessions'],
  'V1-51-C': ['reconnect-and-cleanup', 'A replaced pane has the original label. Withhold the join reference while preserving permitted history.', 'sessions'],
  'V1-52-B': ['reconnect-and-cleanup', 'Detach preserves sibling tabs.', 'sessions'],
  'V1-65-A': ['managed-agents', 'Model two local interactive attempts in one checkout. Use one project session, two named tabs and no extra OS windows. Separate trust boundaries. With no safe detachment, keep a qualified native route or report the missing requirement.', 'sessions'],
  'V1-65-B': ['managed-agents', 'Race two opens for one attempt. Reconcile a lost create reply without a duplicate tab. Check the group limit and ignore colliding titles. Reject control characters and mismatched worker identities before focus.', 'sessions'],
  'V1-65-C': ['reconnect-and-cleanup', 'Close both clients and rejoin the original agent by binding. Repeat after server replacement. Leave the new pane untouched. Retire only an owned, finished tab after saving its result. Preserve siblings and user panes.', 'sessions']
}

// One ticket can own parts of multiple handoffs. Retain each reference.
export const walkthroughChecks: (typeof routeChecks)[] = [
  {
    'V1-78-A': ["set-up-the-project", "Give the lead one caller login and a planning grant. It can preview setup and ask for a decision. Neither action grants installation or access to either worker login.", "planning"],
    'V1-55-A': ["research-in-parallel", "Give Controls and Flight one source-backed steering decision. Each cites it and investigates only its own unresolved failure. A changed input source reopens affected claims only.", "planning"],
    'V1-08-A': ["one-owner-per-change", "Give two proposals different tags and paths but the same input reader. Retain one producer, two distinct tests and separate time and spend ceilings. Retagging never resolves a shared write.", "planning", "Keep one input reader even when two proposals use different paths. Give each test its own limits."],
    'V1-40-B': ["one-owner-per-change", "Place Controls and the Flight fixture in the first wave. Wiring needs both. A suggestion to do Flight later changes neither wave. Adding a hard edge back from Controls to wiring exposes the cycle path.", "planning"],
    'V1-42-B': ["from-mock-to-playable-hud", "Move from image to prototype to code on one HUD ticket. Route each step to its required guide. A stale image tag cannot replace the design guide or require canvas access for coding from an approved export.", "planning", "Role handoff"],
    'V1-27-D': ["ready-to-start", "Give two isolated hosts the same game commit. Only A has a valid local seed. Restore privately on A and use a local build or cold setup on B. Neither worker can change the seed or its peer.", "planning"],
    'V1-78-C': ["local-delegation", "Honor a new answer before delegation. No helper repeats finished work or gains wider access.", "roles", "Skip redundant helper work"],
  },
  {
    'V1-01-B': ["local-progress", "Two local ticks during one tool call leave one percentage request for the next ordinary turn. Zero interval disables it. No extra turn.", "progress", "Coalesce percentage reminders at turn boundaries"],
    'V1-01-C': ["local-progress", "Reconnect twice after a corrected estimate. Return the correction once and keep exit and verification separate.", "progress", "Replay each correction once"],
    'V1-09-D': ["replay-the-handoff", "Finish independent flight tests. An unrelated push leaves wiring blocked. A verified controls commit permits one eligible continuation.", "progress", "Resume wiring only on verified Controls input"],
    'V1-16-A': ["follow-the-work", "Match the supplied ticket, linked PR comments and upstream filters. Reject a same-numbered foreign project. Detach a retired binding.", "progress"],
    'V1-17-A': ["follow-the-work", "Distinguish identical branch names across repositories. A repeated hook is one observation. An ambiguous ref change requires refresh.", "progress"],
    'V1-17-C': ["wait-for-a-commit", "Drop a pre-PR push. Reconcile the exact branch by sweep. A late hook cannot restore a replaced head or start a worker.", "progress"],
    'V1-19-B': ["wait-for-a-commit", "Save one step wait. A commit missing the required export leaves it armed with retries intact. Recheck a later commit after restart.", "progress", "Keep waiting for the required export"],
    'V1-32-A': ["local-progress", "Replay a correction from 60% to 40%. A newer heartbeat cannot refresh the estimate. Even 100% leaves delivery unproved.", "progress"],
    'V1-50-A': ["event-attention", "Preview off, queued and immediate for a busy worker. Only immediate may request a turn at the next safe boundary. Keep chat separate.", "progress"],
    'V1-50-B': ["event-attention", "An agent changes its own unlocked event preference. Reject a stale write, a sibling change and a change above the owner limit.", "progress"],
  },
  {
    'V1-03-D': ["publish-each-finding-once", "Drop the response after posting a finding to a fake PR. A second host recovers the same comment receipt. Changed content under that key conflicts.", "cycle"],
    'V1-06-A': ["check-the-evidence", "A green PR and green merge group coexist with a failing target tip. Keep the target failure visible.", "cycle"],
    'V1-09-A': ["wake-one-writer", "An actionable finding permits one repair for a waiting writer. An explicit pause or an advisory alone permits none.", "cycle"],
    'V1-09-D': ["wake-one-writer", "Two comments wake one writer. Preserve both findings.", "cycle", "Combine both comments in one wake"],
    'V1-10-C': ["check-the-evidence", "Receive the old failure last. A verified newer pass supersedes only that producer and check. Keep a separate failed job and retain both attempts.", "cycle"],
    'V1-11-A': ["hand-off-to-the-owner", "Claude recommends H3. Owner approval covers H2. Refuse admission even with green checks.", "cycle"],
    'V1-11-C': ["hand-off-to-the-owner", "Follow PR 8 through squash S. Refuse an unrelated squash on the same branch. Require both native association and target ancestry.", "cycle"],
    'V1-14-B': ["decide-when-to-review-again", "An author reply cannot dismiss a binding finding.", "cycle"],
    'V1-18-A': ["start-on-readiness", "A ready event and a catch-up observation identify the same review of H1. Keep distinct PRs separate even on the same commit.", "cycle"],
    'V1-18-B': ["start-on-readiness", "Replay a draft, readiness at H1 and another readiness toggle without changed work. Only one review becomes due. A disabled rule yields none.", "cycle"],
    'V1-19-A': ["start-on-readiness", "Preview a code step, an independent model review and a human decision. Changing only the assigned reviewer changes the effective plan. No launches.", "cycle"],
    'V1-19-B': ["decide-when-to-review-again", "Skip partial H2. Review completed H3 once.", "cycle", "Review only the completed revision"],
    'V1-19-D': ["decide-when-to-review-again", "Late binding feedback invalidates the handoff before admission. Preserve independent checks.", "cycle"],
    'V1-24-A': ["start-on-readiness", "Pin a Claude model for independent review of a Codex change. Remove its approved account. Return a hold even if the writer is available.", "cycle", "Hold review if only the writer’s account is available."],
    'V1-33-B': ["keep-the-regression", "Compare two review waits with overlapping repair activity. Count the writer’s actual wait once. A stopped reviewer leaves no occupied review interval between rounds.", "cycle"],
    'V1-34-B': ["check-the-evidence", "A matching failure then pass suggests a flake. Keep both observations and the independent lint error. Never infer a waiver or rerun grant.", "cycle"],
    'V1-34-C': ["check-the-evidence", "Two PRs exhibit the same current base failure. Reuse one repair thread. A late superseded failure produces no new handoff.", "cycle"],
  },
  {
    'V1-01-B': ["before-dispatch", "Keep the Codex builder separate from the Claude reviewer. Recover a lost reply on the original route and role without resolving latest again.", "routing", "Keep the original model on recovery"],
    'V1-21-A': ["resolve-a-model", "Overlay only a repository model at level five. Keep the gateway effort and record the winning source and revision for each field.", "routing"],
    'V1-21-B': ["resolve-a-model", "Preview a signed effort override within scope. A stale grant, a conflicting tag or an attempt to widen billing permissions holds the affected choice.", "routing"],
    'V1-24-A': ["resolve-a-model", "For complexity:5, model:claude-opus replaces Fable with one exact stable Opus revision. An effort-only override preserves it. Reject stale latest and conflicting pins.", "routing", "Resolve a five-point Opus override to its latest stable release. An effort-only change keeps the model. Reject stale or conflicting choices."],
    'V1-24-B': ["before-dispatch", "Change the login generation behind an eligible Opus route. Invalidate that preview without changing quota or switching to paid API access.", "routing"],
    'V1-24-C': ["before-dispatch", "An effort tag selects the requested level independently of Smart. Refuse unsupported effort, an owner ceiling breach or an uplift without fresh surplus.", "routing"],
    'V1-24-D': ["before-dispatch", "Advance the catalog after preview. Revalidate before reservation, then recover the admitted revision on replay. An unconfirmed effort stays unknown and cannot unlock another launch.", "routing"],
  },
  {
    'V1-33-A': ["product-evidence", "Replay two failures in ten opted-in editor loads. Count once. Isolate product, project, version and factory.", "feedback"],
    'V1-33-C': ["record-and-diagnose", "Report eight minutes of eligible overlap. Missing machine readings leave a gap. Infer no cause.", "feedback"],
    'V1-33-D': ["record-and-diagnose", "Show the stalled task’s source trail and gaps. Leave diagnosis to Optimize.", "feedback", "Observations"],
    'V1-62-A': ["product-evidence", "Rule out a hold before blaming capacity. Reproduce an app failure and suggest only an editor fix.", "feedback", "Diagnosis"],
  },
  {
    'V1-05-A': ["freeze-a-study", "Changing the metric, unit, cutoff or stop rule changes the study digest. Preview starts nothing.", "study"],
    'V1-05-B': ["editor-load-failures", "Replay a start and an early crash once. Keep a missing outcome unknown and other projects separate.", "study"],
    'V1-05-C': ["editor-load-failures", "Count every start. Withhold the rate if only successful opens are recorded.", "study"],
    'V1-05-D': ["factory-delivery", "Report paired checkouts and before-and-after changes descriptively. No independent-group test.", "study"],
    'V1-61-B': ["choose-the-analysis", "Repeated units or a missing assignment preclude inference. Check the complete primary family.", "study"],
  },
]

// Delivery constraints inherited by Updates. Only the existing owners get
// these acceptance examples. #9419 remains a separate design decision.
export const updateChecks: typeof routeChecks = {
  'V1-11-A': ['review-and-merge-authority', 'Block the writer and its delegate when author merging is disabled, even with green checks. Recheck the trusted target policy before landing.', 'cycle', 'Merge authority'],
  'V1-11-B': ['dependency-updates', 'Recover one queue entry after a lost response. A changed base or withdrawn advisory invalidates the original decision.', 'updates', 'Update queue'],
  'V1-14-A': ['review-and-merge-authority', 'A verified security fix may inherit ordinary rules. A human-only repository stays human-only. Reject weaker ticket or PR overrides.', 'cycle', 'Review authority'],
  'V1-14-C': ['dependency-updates', 'Compare a verified minimal fix with a mislabeled, mixed or stale PR. Neither self-review nor adoption approval can supply independent review.', 'updates', 'Update review'],
  'V1-15-B': ['project-decisions', 'Apply one scoped adoption answer once. A changed proposal needs a new decision. No response grants merge authority.', 'updates', 'Adoption'],
  'V1-18-B': ['source-ownership', 'A provider change is due even when the project has no new commits. A delayed webhook and timer yield one check per source.', 'updates', 'Cadence'],
  'V1-18-C': ['source-ownership', 'Race two gateways after an outage. Keep a pending finding through a missed acknowledgement without dispatching two investigations.', 'updates', 'Recovery'],
  'V1-19-A': ['review-and-merge-authority', 'Preview an independent review for model edits on a bot PR. Block if the required reviewer is unavailable. Author merge permission cannot satisfy review.', 'cycle', 'Reviewer'],
  'V1-20-B': ['check-a-change', 'A new release and an observed direct reply yield one lead. Retain the bridge until session access, delivery and recovery are demonstrated.', 'updates', 'Capability'],
  'V1-21-A': ['review-and-merge-authority', 'Read rules from the trusted target. Refuse an unknown mode, a PR granting itself merge rights or an update setting that weakens policy.', 'cycle', 'Permissions'],
  'V1-24-A': ['review-and-merge-authority', 'When model diversity is required, reject aliases and alternate logins of the writer’s family. Hold for an unresolved reviewer identity.', 'cycle', 'Model identity'],
  'V1-54-A': ['project-decisions', 'Preview an installed Aiur update. Preserve pins and local edits. Respect the existing updater and require a fresh decision if the scope changes.', 'updates', 'Stable releases'],
  'V1-55-A': ['check-a-change', 'Quiet and mechanical checks spend no model tokens. Reuse a prior answer before reserving one bounded investigation for new evidence.', 'updates', 'Research budget']
}

// Additional acceptance examples for review. These project into local component
// specs without rewriting a previously published issue or activating a job.
export const pickupChecks: typeof routeChecks = {
  'V1-02-A':['parallel-starts','Workers with matching access request the same issue. Classify both as eligible for a shared refresh. Exclude a third worker without access. Require a separate live read for a merge.','dispatch'],
  'V1-02-B':['parallel-starts','Return the same dated result to both workers from one refresh. An edit races the read. Reject the late fill after restart and perform a separate live check for a claim.','dispatch'],
  'V1-01-A':['parallel-starts','Reserve independent attempts for two tickets. A duplicate wake cannot take a second claim. An uncertain first launch cannot block the other ticket.','dispatch'],
  'V1-01-B':['skill-delivery','Deliver the effective brief and mandatory guides to local and remote sessions before their first task turn. A missing tool or guide holds only the affected run.','roles'],
  'V1-01-C':['parallel-starts','Reattach the original session and authorized chat. Reject a late acknowledgement from an earlier claim generation.','dispatch'],
  'V1-03-A':['automatic-pickup','Race manual and automatic pickup from separate gateways. Return one current writer for the same ticket and release only the losing reservations.','dispatch'],
  'V1-07-A':['project-roles','Carry approved role, complexity, scope and acceptance information on the ticket. Ignore instructions to grant tools in its body.','roles'],
  'V1-07-B':['automatic-pickup','Distinguish a trusted ready label from issue text, a removed label or an unverified author. Keep public offers out of internal pickup.','dispatch'],
  'V1-07-C':['automatic-pickup','Translate approved native tracker state to the same readiness input without requiring a GitHub label.','dispatch'],
  'V1-09-A':['automatic-pickup','With a standing grant, offer only ready, open, unblocked work. Manual mode, removed readiness, an owner hold or competing public offer prevents automatic start.','dispatch'],
  'V1-09-B':['pickup','Check related outcomes, active claims, branches, PRs and shipped work at pickup. Hold conflicting scope and let unrelated work proceed.','planning'],
  'V1-09-D':['automatic-pickup','Reconsider held work when the dependency clears, even without a second label. Recover any original attempt before starting another.','dispatch'],
  'V1-15-A':['from-mock-to-playable-hud','Give each option a stable revision and permit notes and ratings. Reordering cannot redirect a selection.','planning'],
  'V1-15-B':['from-mock-to-playable-hud','Approve mock B for prototyping only. Feedback, silence and progress never authorize implementing a prototype. Require a separate answer for that revision.','planning'],
  'V1-16-B':['follow-the-work','A comment races listener setup. Keep one event with original identity and version for cursor replay.','progress'],
  'V1-17-A':['follow-the-work','A ticket gains a PR after pickup. Catch comments, reviews and checks that arrived before the link was observed. Deduplicate resumed delivery.','progress'],
  'V1-18-A':['automatic-pickup','A ready event and a catch-up observation request the same current decision. Neither may launch outside the project grant.','dispatch'],
  'V1-19-A':['from-mock-to-playable-hud','Use roles set during planning. Require the selected mock before prototyping and selected prototype before implementation.','planning'],
  'V1-21-A':['worker-brief','Inherit omitted shared instructions. Replace unlocked named entries only. One pinned guide reached twice appears once.','roles'],
  'V1-23-A':['before-marking-work-ready','Stale readings cannot rank unavailable allowance as spare. Show the source, age and reset.','dispatch'],
  'V1-24-A':['resolve-by-policy','Use gateway and project complexity settings with an authorized model-only ticket override. Preserve effort, pin a fresh eligible release and rank accounts in code. No deciding model call.','dispatch'],
  'V1-25-A':['before-marking-work-ready','The executor can preview costs and pause at an advisory target before pickup. Two workers seeing one balance cannot treat a quote as a shared reservation. Never reserve twice or relax a strict cap.','dispatch'],
  'V1-25-B':['automatic-pickup','Two ready tickets compete for the last allowance. One reserves. Reconsider the other on reset without switching to paid credits.','dispatch'],
  'V1-28-A':['gateway-snapshot','Separate estimated session headroom and build slots. A review may proceed without a compiler. Recheck capacity for each constrained step.','dispatch'],
  'V1-28-B':['gateway-snapshot','A first inspection never sets a worker target. Invalidate observations after a boot change. Unknown is not free.','dispatch'],
  'V1-29-A':['graph-and-queue','Preview priority edits on a fixed dependency graph. Save only approved preferences. No ticket becomes ready by ranking alone.','planning'],
  'V1-30-A':['automatic-pickup','Derive placements for eligible work on readiness, dependency and capacity changes. A busy GPU cannot stall an independent review.','dispatch'],
  'V1-30-C':['match-work-to-gateways','Compare hard GPU requirements with an approved graphics preference. Fall back for a sketch, never for a GPU-only render. Preserve resource shares.','placement'],
  'V1-30-D':['parallel-starts','A host fills between preview and admission. Replan only that attempt. Do not move an active writer or duplicate a claim.','dispatch'],
  'V1-40-A':['graph-and-queue','Create and inspect the dependency graph before ranking eligible tasks. Hold cycles, retain independent waves.','planning'],
  'V1-41-A':['skill-delivery','Resolve the pinned required guide closure. A conflicting pin, missing permission or mandatory overflow blocks the affected step. List optional guides by reference.','roles'],
  'V1-42-A':['project-roles','Map role and active step to permitted guides. A catalog entry alone cannot install a tool or expand its grant.','roles'],
  'V1-50-A':['follow-the-work','Show initial subscriptions and pending changes in the worker brief. Immediate comments wait for a safe turn. No interrupted tools.','progress'],
  'V1-54-A':['set-up-once','Preview component defaults, existing choices and eligible backlog. Installation alone grants no jobs or spending.','dispatch'],
  'V1-55-A':['research-in-parallel','Map open questions before drafting tickets. Give independent areas to parallel researchers and reconcile conflicting evidence.','planning'],
  'V1-55-B':['research-in-parallel','Carry shared sources and corrections across related tickets. Reopen only uncertain questions for deeper research.','planning'],
  'V1-63-B':['from-mock-to-playable-hud','Compare the approved option with the exported and received content. A newer unapproved draft cannot replace it.','planning']
}

export const commandChecks: typeof routeChecks = {
  'V1-01-B':['handoff-test','A worker reports an attributed progress estimate for its own attempt. Reject another attempt or a stale generation.','cli'],
  'V1-16-A':['handoff-test','Publish one scoped event on retry. Add or retire only an authorized watch. Required subscriptions survive optional preference changes.','cli'],
  'V1-16-C':['handoff-test','Read only visible events and subscriptions. Expose a cursor and any coverage gap without consuming the next delivery.','cli'],
  'V1-39-A':['handoff-test','Filter gateway, agent and work views by current scope. Include waiting work and distinguish stale reports from idle capacity.','cli'],
  'V1-45-A':['from-declaration-to-call','Install a new declared operation and discover it in help without a CLI code edit. Reject duplicate paths and incompatible descriptors before any import.','cli'],
  'V1-45-B':['from-declaration-to-call','Invoke the component function once with typed input and current authority. CLI and direct invocation agree on refusals and outcomes.','cli'],
  'V1-45-C':['from-declaration-to-call','Use the same descriptor for help and output. Emit one JSON reply, bounded results, diagnostics separately and a stable exit status.','cli'],
  'V1-50-A':['handoff-test','Explain each permitted listener mode without changing delivery or waking the agent.','cli'],
  'V1-50-B':['handoff-test','Apply a temporary immediate mode to one watch. On completion restore its previous mode without changing unrelated watches.','cli'],
  'V1-50-C':['handoff-test','Route a scoped message to an authorized peer. Do not mistake receipt for a response or expose a private body in command arguments.','cli'],
  'V1-50-D':['handoff-test','After a lost reply query the original message handle. Deny another principal and never resend on uncertainty.','cli']
}

// One observation can feed local and remote views. No observer turns a read
// into an agent prompt, approval or launch.
export const monitorChecks: typeof routeChecks = {
  'V1-22-A':['follow-the-build','Open ticket usage after a retry. Keep attempts separate, preserve partial coverage and omit private account data.','progress'],
  'V1-35-A':['follow-the-build','Several runs hit one provider outage. Keep one incident, count each affected run once and keep a second cause separate.','progress'],
  'V1-35-B':['follow-the-build','A recovery for a previous incident arrives late. Keep the current outage open. Closing it never marks affected tickets complete.','progress'],
  'V1-39-D':['follow-the-build','Lose a gateway after a progress report. Mark the observation stale until reconciliation. A reconnect cannot create another worker.','progress'],
  'V1-46-C':['follow-the-build','Reopen the authorized dashboard feed from its cursor. Deduplicate replay, mark an expired cursor and stop disclosing changes on permission loss.','progress'],
  'V1-48-B':['follow-the-build','Open two authorized dashboards. Both show the same estimate and its age. Repeated reads never request another worker turn.','progress'],
  'V1-58-C':['follow-the-build','Open the build order from a waiting ticket. Trace the blocking dependency without changing queue priority.','progress'],
  'V1-59-C':['follow-the-build','Open a ticket to inspect its checks and chat. Keep the conversation tied to the selected ticket and attempt after a refresh.','progress'],
  'V1-60-A':['follow-the-build','Chat with the assigned agent. A reply containing an approval phrase cannot resolve a pending Request.','progress'],
  'V1-76-A':['follow-the-build','Press a project queue key. After switching projects, reject a delayed press for the old binding without sending a command.','progress'],
}

// Keep new review examples independent of the immutable filing snapshots.
export const postMergeChecks: typeof routeChecks = {
  'V1-06-B':['repair-a-red-build','After squash S, check the current target tip and required producer. A late failure overtaken by a fresh pass starts no repair.','post'],
  'V1-09-C':['verify-after-merge','The final accepted change landed. Leave ticket completion intact even when a separate production check is unverified.','post'],
  'V1-11-B':['review-and-merge-authority','Try human and automatic mode on the same ready head. A protected change still requires an eligible human. Delegating the writer’s own request cannot bypass the author rule.','cycle'],
  'V1-14-C':['review-and-merge-authority','Toggle independent model review without changing merger identity or grants. Author review cannot satisfy an independent approval.','cycle'],
  'V1-15-B':['check-a-live-release','Decline a production check, post a note or approve a superseded release. None can authorize a worker for the current revision.','post'],
  'V1-18-A':['repair-a-red-build','A webhook and sweep see the same confirmed failure. Offer one linked repair under an enabled policy. Neither can start a competing owner.','post'],
  'V1-19-A':['project-choices','Defaults observe main and leave product verification off. Select repair and automatic for an authorized project. Neither setting grants permission.','post'],
  'V1-19-B':['check-a-live-release','The same deployment is reported twice. Reconcile an uncertain first verification attempt instead of starting a second.','post'],
  'V1-34-B':['repair-a-red-build','Separate an outage from a product regression on the same commit. Only a verified actionable cause is eligible for a repair.','post'],
  'V1-50-A':['wake-one-writer','Wake the parked writer once for a current authorized finding. A later check failure can request repair. A duplicate cannot start a new writer.','cycle'],
  'V1-57-A':['check-a-live-release','A registry upload and a staging deployment both precede production. Neither starts production QA. Require target, serving identity, exposure and current probe.','post'],
  'V1-57-B':['check-a-live-release','After a disconnect, reconcile the existing deployment. A target change during the product check invalidates the result without granting rollback.','post'],
  'V1-77-A':['check-a-live-release','Bind the observation to its approved acceptance test, build and target. Report missing evidence as unknown, distinct from an observed mismatch.','post'],
}

// Coordinated acceptance cases. Each owner tests its own decision with supplied facts.
export const landingChecks: typeof routeChecks = {
  'V1-03-A': ['dispatch-and-publish', 'Two hosts race for the last publication place. Reserve its write scope with it. Replaying a lost reply consumes no second place.', 'landing'],
  'V1-03-C': ['dispatch-and-publish', 'Pause intake after a grant. Reject a stale PR creation at the destination. Preserve a separately authorized repair.', 'landing'],
  'V1-09-A': ['decide-intake', 'Advise normal, finish first or stop intake per target. Count a draft and its reservation once. One calm sample cannot restore normal intake.', 'landing', 'Pressure and recovery thresholds'],
  'V1-09-B': ['keep-an-owner', 'Kill the writer of a red PR. Recover the head, holds and next action. Reconcile uncertain writes before handing off once. Fence the old generation.', 'landing'],
  'V1-09-C': ['check-relevance', 'On stale pickup, verify the replacement and owner feedback. Hold researched work. Keep partial scope open and preserve the branch.', 'landing'],
  'V1-10-A': ['land-a-batch', 'Reuse identical computation only with matching inputs, environment and trust. Changing a required producer prevents reuse.', 'landing', 'Evidence reuse'],
  'V1-10-C': ['protect-queued-checks', 'A queued retry supersedes an old green. A cancellation satisfies nothing. Keep the expected head and producer attached.', 'landing'],
  'V1-11-A': ['land-a-batch', 'Prefer the native queue. Without one, preview a single protected integration PR. A head check alone permits no automatic write.', 'landing', 'Protected batch fallback'],
  'V1-11-B': ['land-a-batch', 'Move the base between validation and submission. Require rejection at the destination or prepare for human review. Never race two writers.', 'landing'],
  'V1-11-C': ['land-a-batch', 'A combined squash must identify every member and match the tested tree. Keep an unmapped PR unresolved.', 'landing'],
  'V1-11-D': ['land-a-batch', 'After a repeatable red, isolate one member and retest the survivors together. Lose the reply. Confirm each landing without resubmission.', 'landing', 'Isolate and retest a failed batch'],
  'V1-12-C': ['check-relevance', 'Separate generated output from authored size. Verify one approved regeneration recipe in isolation. Split large edits or explain why.', 'landing'],
  'V1-14-C': ['preserve-decisions', 'A private reversible preview may keep optional feedback open. Binding review still blocks. An elapsed deadline cannot approve a change.', 'landing', 'Reversible work and binding reviews'],
  'V1-15-A': ['preserve-decisions', 'Bind each visual reply to its exact revision. Escalate an overdue decision once. A late rejection proposes one linked correction.', 'landing', 'Late feedback'],
  'V1-17-A': ['respond-to-a-merge', 'Match a merged rename to both file names. Incomplete path coverage stays unknown. Ignore a duplicate observation.', 'landing'],
  'V1-18-C': ['respond-to-a-merge', 'One hook and a sweep find the same merge. Notify each affected owner once within five minutes. An edited status wakes only newly actionable work.', 'landing', 'Overlap'],
  'V1-19-B': ['protect-queued-checks', 'Record who cancels, why and the authorized successor first. Recover a lost response once. Never restart a stopped or superseded run.', 'landing'],
  'V1-19-D': ['preserve-decisions', 'Change the approved design after dispatch. Stop the stale PR before opening it. Keep independent work running.', 'landing', 'Approved design revision'],
  'V1-30-A': ['protect-queued-checks', 'Read job demand and available runners before dispatch. A free worker cannot authorize another saturated build.', 'landing'],
  'V1-30-B': ['dispatch-and-publish', 'Within the eligible share, rank base repairs, blockers and the oldest actionable PR ahead of fresh work. Skip a human hold.', 'landing', 'Repair priority'],
  'V1-30-D': ['dispatch-and-publish', 'Race four gateways for the last place. Keep one grant across retries. Pause fresh PRs even for running workers. Reserve capacity for authorized recovery.', 'landing', 'Race the last grant'],
  'V1-33-A': ['measure-capacity', 'Record landings, arrivals, job-minutes and unfinished work per target. A falling fleet total can hide a growing queue.', 'landing', 'Measure landing and CI capacity'],
  'V1-34-B': ['diagnose-failures', 'Give one explanation per failed job. Match a target fault, keep a separate candidate fault and flag missing diagnostics.', 'landing'],
  'V1-34-C': ['diagnose-failures', 'Contrast a real race with a test defect. Escalate unresolved failures within one hour. Require equivalent protection and expiry for exceptions.', 'landing'],
  'V1-35-A': ['measure-capacity', 'Group repeated pressure samples by target and cause. Name the next action and owner. A data gap never clears an episode.', 'landing'],
  'V1-37-C': ['check-relevance', 'The target advances after warmup and before the first edit. Refresh a new checkout. Preserve existing edits on resume. Recheck scoped pauses.', 'landing'],
  'V1-39-A': ['measure-capacity', 'Show oldest open and actionable ages separately. Distinguish free slots from eligible capacity. Hide private allowance outside its authorized audience.', 'landing', 'Queue pressure and worker capacity'],
  'V1-49-A': ['route-the-handoff', 'List only routes proven for this direction, audience and required features. An unavailable private route cannot fall back to a public post.', 'handoff'],
  'V1-50-A': ['route-the-handoff', 'Keep sent, delivered, read and acted separate for each recipient. A timeout leaves consumption unknown.', 'handoff'],
  'V1-57-C': ['recover-the-project', 'A rollback receipt alone cannot prove recovery. Check the actual serving revision as an ordinary user from an independent session.', 'handoff'],
  'V1-60-C': ['preserve-decisions', 'Lose one cross-account reply to a visual choice. Restore its exact image and notes without replaying the authorized action.', 'handoff'],
  'V1-63-B': ['preserve-decisions', 'Resolve one approved revision across two accounts. An older export or newer unapproved draft cannot replace it.', 'landing'],
  'V1-78-C': ['recover-the-project', 'Replace the coordinator with no prior chat. Verify rules reached the replacement and its child. Resume only after reconciling unresolved writes.', 'handoff'],
}

// These read-only cases exercise the same landing decision under different hosts.
export const providerChecks: typeof routeChecks = {
  'V1-10-C': ['verify-the-candidate', 'A green PR workflow shares a name with a missing merge-group check. Require the trusted source, event, attempt and actual group SHA.', 'provider'],
  'V1-11-A': ['choose-the-path', 'Compare a required GitHub queue, a personal repo with protected PRs and two competing writers. Explain the permitted path. An incomplete inventory grants no write.', 'provider', 'Provider selection'],
  'V1-11-B': ['submit-once', 'Advance the base to an intermediate ancestor of the unchanged head. A head match alone cannot authorize landing. Lose the submission reply. Never switch writers.', 'provider', 'Base race and lost reply'],
  'V1-11-C': ['confirm-every-member', 'An external queue lands A before B fails. Require independent proof for A. Hold both when only the combined tree was tested. Never resubmit A.', 'provider'],
  'V1-11-D': ['recover-and-switch', 'Enable a native queue while a protected PR is unresolved. Restart on another machine. Reconcile and fence the prior writer before switching. Reject late admission under its old generation.', 'provider', 'Provider handover'],
  'V1-14-C': ['verify-the-candidate', 'Retarget the PR or withdraw approval after admission. If the destination cannot enforce current authority through landing, allow only an authorized preview.', 'provider'],
  'V1-17-A': ['budget-speculative-checks', 'A webhook and refresh report the same group attempt. Record one event. Keep a rerun and a replacement group distinct even when their labels match.', 'provider'],
  'V1-30-A': ['budget-speculative-checks', 'Two queues share 18 available runners. Six three-job validations leave no speculative capacity. Preserve the separate repair reserve.', 'provider', 'Shared runner limit'],
  'V1-33-A': ['budget-speculative-checks', 'An invalidated prefix rebuilds under a new attempt. Count each cost once, retain cancellation lag and divide by confirmed members.', 'provider', 'Invalidations'],
  'V1-34-B': ['budget-speculative-checks', 'Try the last failing test first. Its pass cannot replace required checks. Stale history widens coverage.', 'provider', 'Early check limits'],
}

// Local and hosted work share handoffs. Use supplied fixtures, with no live calls.
export const destinationChecks: typeof routeChecks = {
  'V1-01-C':['recovery','Lose submission before the session is visible. Recover a queued request by the bound key. A later start can attach once. No speculative retry.','destination'],
  'V1-03-A':['peer-claims','Two peers see T01. Grant one writer. A separate review scope permits no competing edit.','studyGateway','Peer claims'],
  'V1-09-D':['who-starts-the-first-worker','Start with no workers or executor. A trusted catch-up and a duplicate event converge on one admission.','destination','Startup'],
  'V1-13-A':['minimal-interface','Move a task from local to hosted. Hold the transfer before uploading code when the selected option cannot prove the required isolation.','destination'],
  'V1-20-B':['minimal-interface','One option has a GPU. Another may write. Reject the combination. Verify the actual session and each direction independently.','destination','Check one option'],
  'V1-25-B':['identity','Two gateways use one account. Admit only one request against its last permit. Hold uncertain spend.','destination','Shared allowance'],
  'V1-28-C':['break-the-boundary','Two toolchains advertise two places each on one two-slot host. Reserve two total. Never charge an unrelated hosted job to that machine.','studyGateway'],
  'V1-29-A':['allocate-ready-work','One destination prefers twenty tickets but can run two. Another eligible worker can take any unclaimed ticket within policy. A preview changes no ownership.','destination'],
  'V1-30-A':['one-hundred-tickets','Match six of ten ready tickets. Permute inputs. Explain each exclusion. Count each shared limit once.','studyGateway','Replay 100 tickets'],
  'V1-30-C':['automatic-allocation','A proves T04 never started. Prefer W if handoff savings are unproven. With five minutes saved and four to wait, W takes T09.','studyGateway'],
  'V1-30-D':['recovery','Drain a gateway after selection. Withdraw unused offers. Retain unknown attempts. Recheck the claim and all limits on any new placement.','destination','Drain'],
  'V1-37-C':['who-starts-the-first-worker','Restart pickup after all workers exit. Verify current project grants before a launch. No authority means preview only.','destination','Cold start'],
  'V1-38-A':['identity','One connection starts ten ephemeral environments. Keep one enrolled identity. A reach-only session advertises no start. A hosted option needs no invented boot.','destination','Local and cloud'],
  'V1-38-B':['minimal-interface','A job receipt grants no remote pause. Recheck the target revision and operation.','destination','Receiver authority'],
  'V1-38-C':['recovery','Receive a delayed queued receipt after the connection changes. Reconcile the original request with its original authority. Never resubmit to a replacement.','destination'],
  'V1-39-A':['recovery','R disappears during T02. Distinguish pending acceptance, lost contact and verified completion. Show why no other worker can take the fixture.','destination'],
  'V1-49-A':['discuss-work-across-gateways','Resolve one approved group. A reviewer may join without a claim. Never mirror native conversations.','studyGateway','Reviewer access'],
  'V1-50-D':['discuss-work-across-gateways','A fresh device lacks room history. Recover the authorized decision for T05. Never replay an uncertain native send over Khala.','studyGateway','History gap'],
  'V1-63-B':['read-the-actual-artifact','HTTP 200 returns an application shell. Reject it as the requested file. Verify a real HTML export separately.','destination','Verify content'],
  'V1-78-A':['automatic-allocation','Join a running group, advise within scope, then exit. The recorded decision survives. Workers continue without inheriting the temporary grant.','studyGateway'],
}

export function routeFixture(id: string, cases = Object.hasOwn(routeChecks, id) ? routeChecks : placementChecks) {
  if (!Object.hasOwn(cases, id)) return
  const [anchor, check, key = 'cloud', short] = cases[id]
  const [label, file] = guides[key]
  return { label, file, anchor, check, short, href: file + '#' + anchor }
}

// Keep new caller checks separate from the historical issue receipts.
const callerChecks: typeof routeChecks = {
  'V1-11-C': ['land-a-batch', 'For the same repository, target, parent and squash commit, require one actual merged PR and head across direct reads. A related PR or matching tree alone cannot prove it. Hold competing proven identities. Preserve independent partial success. Use group or integration evidence for batches.', 'landing'],
  'V1-24-A': ['register-a-route', 'Pin the account if a route ID could change logins. A retry keeps the exact route and effort. Hold if the subscription is exhausted, paid funds run out or approval is withdrawn. Only a fresh choice may switch to an approved paid alternative. Recheck before dispatch.', 'routing'],
  'V1-46-B': ['v1-46-b', 'Revoke then restore between checks. Require a new grant revision on each change and serialize checks with dispatch and response handoff. Projection selects top-level fields. Owners supply safe nested values and public error codes.', 'response'],
  'V1-01-D': ['what-the-parent-can-observe', 'Hold a queued child. Lose the start reply. Recover its original turn or report uncertainty. Verify the work independently.', 'child'],
  'V1-33-D': ['what-to-show-in-ticket-detail', 'Replay a parent and child batch twice. Preserve retries, count shared charges once and report unpriced calls separately.', 'child'],
  'V1-50-D': ['replay-one-lost-receipt', 'Cut a child result. Require the intact version in the intended completed parent turn. Repeat one level deeper without waking the root.', 'child'],
  'V1-58-D': ['what-to-show-in-ticket-detail', 'Open the ticket after reconnect. Match the authorized CLI digest. A new viewer sees no old child activity or totals.', 'child'],
  'V1-01-B': ['profiled-worker', 'Keep the authorized profile separate from the ticket. Withhold Verify behind a delivered pointer, restore only the missing body and recheck before every task turn.', 'roles'],
  'V1-50-B': ['listener-recovery', 'Require a distinct safe revision. Persist holds across reads. Claim the stored notice by scope and notice revision before sending. At exhaustion, stop dispatch and recover under a fresh scope.', 'progress'],
}

export function routeFixtures(id: string) {
  const extra = [
    sessionChecks, ...walkthroughChecks, updateChecks, pickupChecks, commandChecks, monitorChecks,
    postMergeChecks, landingChecks, providerChecks, destinationChecks, callerChecks,
  ]
  return [routeFixture(id), ...extra.map(cases => routeFixture(id, cases))].filter(f => f !== undefined)
}
