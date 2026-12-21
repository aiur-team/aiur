// Research examples for the existing owner and its allowed test. These are
// capability checks with simulated peers, never an instruction to dispatch.
export const routeChecks: Record<string, [section: string, check: string]> = {
  'V1-01-A': ['recovery', 'A repeated subscription task reserves once. Changing its bound intent to a hosted API conflicts. Zero launches.'],
  'V1-01-B': ['cloud-launch', 'A cloud host lacks required role, checkout or upload evidence. Withhold the task before sending sensitive content.'],
  'V1-01-C': ['recovery', 'Lose the hosted handle after acceptance. Recover the original attempt or report uncertainty. No second turn. A cancel request alone proves no stop.'],
  'V1-01-D': ['recovery', 'Verify the original remote report by digest. Reject a summary without bytes.'],
  'V1-16-B': ['event-delivery', 'A gateway and controller relay the same remote progress event. Append once before fan-out. A changed payload under the same identity conflicts.'],
  'V1-16-C': ['event-delivery', 'Resume a retained subscription on another machine. A missing range or replaced worker requires a scoped snapshot.'],
  'V1-17-C': ['event-delivery', 'A stale PR event follows a force-push. Recheck the current head and blocker before considering the wait ready.'],
  'V1-18-C': ['event-delivery', 'Race a webhook and timer across gateways. One reconsideration. No stale start or new cloud session.'],
  'V1-19-B': ['event-delivery', 'Lose an upstream notification during sleep. Restore the saved wait elsewhere, recheck authority and continue only incomplete steps.'],
  'V1-20-A': ['who-can-message-whom', 'Compare native children, independent peers, an owned cross-provider thread and a group. Describe sender, recipient and return requirements separately.'],
  'V1-20-B': ['who-can-message-whom', 'Distinguish one-way Claude cloud messages from replies. A Codex queue receipt cannot prove wake, consumption or control of an unrelated cloud task.'],
  'V1-20-C': ['who-can-message-whom', 'An unsupported operation before send may use an approved Runner handle or Khala. Denied, accepted and uncertain sends produce zero alternate submissions.'],
  'V1-24-A': ['subscription-only', 'Choose the approved Claude or Codex subscription with no API key. Reject a silent change of host, account or payer even for the same model.'],
  'V1-24-B': ['subscription-only', 'Detect an effective billing override, expired sign-in or revoked cloud grant. Preserve the account boundary and explain the missing operation without exposing credentials.'],
  'V1-25-A': ['subscription-only', 'A subscription may spend credits. Unknown overage protection cannot satisfy an included-allowance-only quote for unattended work.'],
  'V1-25-D': ['recovery', 'After an uncertain hosted launch, retain the original reservation. A second caller cannot release it or charge a replacement.'],
  'V1-38-A': ['cloud-launch', 'A managed task shares an enrolled machine’s name. Never infer a receiver grant or local capacity from that name.'],
  'V1-49-A': ['who-can-message-whom', 'Direct consent cannot authorize a wider audience. Recheck recipients before offering Khala across providers or machines.'],
  'V1-49-B': ['who-can-message-whom', 'A shared post proves publication only. Preserve sender and message identity after reconnect. Do not resend to a second host.'],
  'V1-50-A': ['event-delivery', 'Exercise Steer, Sync, Async and Mute with active, idle and pull-only targets. A missing operation never increases interruption or spend.'],
  'V1-50-C': ['who-can-message-whom', 'Require the intended recipient attempt and consuming turn. A queued message or terminal echo is insufficient.'],
  'V1-50-D': ['recovery', 'Lose an acknowledgement. Recover from another host or report unknown. No duplicate wake or alternate worker.'],
  'V1-54-B': ['subscription-only', 'Preview Claude-only and Codex-only setups without developer keys. Keep an authorized manual handoff available if cloud automation is absent.'],
  'V1-77-C': ['coverage', 'Compare receipt, denial and replay across each advertised route.']
}
