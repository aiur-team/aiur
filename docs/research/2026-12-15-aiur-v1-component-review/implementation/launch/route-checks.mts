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
  docs: ['Guides', 'integration/GUIDE-PATHS.md']
} as const

export const routeChecks: Record<string, [section: string, check: string, guide?: keyof typeof guides]> = {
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

export function routeFixture(id: string, cases = Object.hasOwn(routeChecks, id) ? routeChecks : placementChecks) {
  if (!Object.hasOwn(cases, id)) return
  const [anchor, check, key = 'cloud'] = cases[id]
  const [label, file] = guides[key]
  return { label, file, anchor, check, href: file + '#' + anchor }
}

export function routeFixtures(id: string) {
  return [routeFixture(id), routeFixture(id, sessionChecks)].filter(f => f !== undefined)
}
