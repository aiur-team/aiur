// Research examples for the existing owner and its allowed test. These are
// checks with supplied evidence, never an instruction to dispatch.
const guides = {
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

export function routeFixture(id: string, cases = Object.hasOwn(routeChecks, id) ? routeChecks : placementChecks) {
  if (!Object.hasOwn(cases, id)) return
  const [anchor, check, key = 'cloud', short] = cases[id]
  const [label, file] = guides[key]
  return { label, file, anchor, check, short, href: file + '#' + anchor }
}

export function routeFixtures(id: string) {
  return [routeFixture(id), routeFixture(id, sessionChecks), ...walkthroughChecks.map(rows=>routeFixture(id, rows)), routeFixture(id, updateChecks)].filter(f => f !== undefined)
}
