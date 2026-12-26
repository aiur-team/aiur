// These are product examples, independent of the order of implementation.
// Each row names a consumer, the tool it uses, a caller-visible reason and
// the spec behind the example. Publish only the first three fields.
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'

const examples = [
  ["aiur", "project-setup", "Setup previews the selected tools and preserves the project’s settings.", "components/BO-54.md#design"],
  ["aiur", "cli", "The CLI lists available commands before loading their handlers.", "components/BO-45.md#design"],
  ["aiur", "executor-fallback", "Executor can coordinate a larger task across the selected machines.", "components/BO-78.md#design"],
  ["agent-sandbox", "workspace-manager", "Sandbox limits file access to the worker’s assigned checkout.", "components/BO-13.md#design"],
  ["aiur-sdk", "group-quota", "The SDK reads an account’s remaining allowance and preserves the time of the reading.", "components/BO-44.md#v1-44-a"],
  ["artifact-bridge", "capability-routing", "An export checks for native support first and stops on denial without calling a helper.", "components/BO-63.md#v1-63-a"],
  ["artifact-bridge", "group-providers", "A file transfer can use separately selected source and destination accounts.", "components/BO-63.md#interfaces"],
  ["attention-inbox", "incident-alerts", "The inbox lists unresolved incidents and checks the original incident for closure.", "components/BO-36.md#design"],
  ["build-activity-board", "group-build-order", "The board opens the dependency graph to show which work can start together.", "components/BO-58.md#design"],
  ["ci-diagnosis", "github-access", "CI retrieves missing job logs within the GitHub request budget.", "components/BO-34.md#design"],
  ["ci-diagnosis", "message-delivery", "CI sends the diagnosis to the agent handling the repair when authorized.", "components/BO-34.md#design"],
  ["cli", "group-runner", "The CLI uses aiur agent run to start one authorized attempt in the chosen workspace.", "components/BO-01.md#interfaces"],
  ["cli", "pr-evidence-check", "The CLI uses aiur pr verify to check whether the evidence covers the current commit.", "components/BO-10.md#interfaces"],
  ["cli", "merge-queue", "The CLI uses aiur merge enqueue to queue a reviewed change after a fresh eligibility check.", "components/BO-11.md#interfaces"],
  ["configuration-optimizer", "group-delivery", "Optimize looks for repeated delays in a saved delivery report before suggesting a change.", "integration/OPTIMIZE.md#where-the-judgement-lives"],
  ["configuration-optimizer", "experiment-statistics", "Optimize checks how certain the measured gain is before recommending a new setting.", "components/BO-62.md#design"],
  ["conversation-widget", "speech-transcription", "Chat puts dictated words in an editable draft and waits for you to send it.", "components/BO-60.md#outcome"],
  ["conversation-widget", "request", "Chat opens the decision form so you can confirm a choice separately from sending a message.", "components/BO-60.md#design"],
  ["dashboard", "request", "Dashboard opens a decision form and sends your confirmed choice to Request.", "components/BO-48.md#design"],
  ["device-pairing", "group-gateway", "A paired device checks project access with the gateway each time it connects.", "components/BO-68.md#design"],
  ["documentation-site", "release-automation", "The guide checks the published version and operation before showing a runnable example.", "components/BO-56.md#interfaces"],
  ["documentation-site", "ui-kit", "The guide uses shared controls to keep embedded examples consistent with the app.", "components/BO-56.md#design"],
  ["documentation-site", "group-discovery", "Docs shows the skill that matches each published operation.", "components/BO-56.md#design"],
  ["donate", "group-quota", "Planned for Donate. Usage could show when your allowance was checked and when it resets.", "../../../spec/volunteer-agents.md#decision"],
  ["donate", "spend-limits", "Planned for Donate. Budget could reserve a share of your allowance across projects.", "../../../spec/volunteer-agents.md#decision"],
  ["donate", "group-runner", "Planned for Donate. Runner could reconnect to the same task after an interruption.", "../../../spec/volunteer-agents.md#decision"],
  ["elevenlabs-adapter", "group-providers", "The voice adapter uses the selected account and provider for one approved speech operation.", "components/BO-74.md#design"],
  ["executor-fallback", "group-tickets", "Executor compares the next permitted ticket actions across projects.", "components/BO-78.md#design"],
  ["executor-fallback", "request", "Executor submits decisions only for requests the owner has delegated.", "components/BO-78.md#design"],
  ["fleet-view", "group-gateway", "Fleet refreshes machine status from authorized gateways.", "components/BO-39.md#design"],
  ["fleet-view", "run-snapshots", "Fleet compares recent run snapshots across machines.", "components/BO-39.md#design"],
  ["group-build-order", "research-spike", "Planners use research findings to split work and identify prerequisites.", "components/BO-40.md#design"],
  ["group-build-order", "group-tickets", "The planner uses ticket status to show which prerequisites still block work.", "components/BO-40.md#design"],
  ["group-delivery", "group-telemetry", "Analytics counts retries from recorded runs without counting the same event twice.", "components/BO-33.md#design"],
  ["group-delivery", "group-usage", "Analytics uses corrected token totals when comparing the cost of delivered work.", "components/BO-33.md#design"],
  ["group-discovery", "shared-contracts", "The skill index matches operations by their full names and flags conflicting definitions.", "components/BO-42.md#v1-42-a"],
  ["group-experiments", "speech-synthesis", "A voice study checks which clips played before counting listener ratings.", "components/BO-05.md#v1-05-b"],
  ["group-intake", "group-tracker", "Intake checks existing issues before proposing a new ticket.", "components/BO-08.md#v1-08-a"],
  ["group-providers", "group-quota", "The model selector checks remaining allowance before recommending higher effort.", "components/BO-24.md#design"],
  ["group-providers", "spend-limits", "The model selector checks spending authorization for the chosen account before launch.", "components/BO-24.md#design"],
  ["group-runner", "group-providers", "Runner launches the selected model on the approved account.", "launch/MODEL-REGISTRY.md#where-the-boundaries-fall"],
  ["group-runner", "group-skills", "Runner delivers the role’s required instructions before the first turn.", "components/BO-01.md#design"],
  ["group-scheduler", "group-queue", "Scheduler compares recent machine time with each project’s assigned share.", "components/BO-30.md#design"],
  ["group-scheduler", "host-capacity", "Scheduler checks available machine slots before placing a job.", "components/BO-30.md#design"],
  ["group-tickets", "group-runner", "The ticket handler confirms the agent started before marking work active.", "components/BO-09.md#v1-09-a"],
  ["group-tracker", "github-access", "The issue tracker reads GitHub issues through the shared request budget.", "components/BO-07.md#design"],
  ["group-triggers", "event-journal", "Workflow triggers match incoming events against rules before dispatching work.", "integration/INDEPENDENT.md#direct"],
  ["group-workflow", "group-runner", "The workflow engine checks run results to resume only unfinished steps.", "components/BO-19.md#design"],
  ["host-capacity", "agent-sandbox", "Gateway waits for Sandbox to confirm that every helper stopped before freeing a slot.", "components/BO-28.md#design"],
  ["incident-alerts", "event-journal", "The incident monitor groups repeated failure events and counts the affected runs once.", "components/BO-35.md#v1-35-a"],
  ["main-branch-health", "github-access", "Review fetches the latest checks for the current branch tip.", "components/BO-06.md#design"],
  ["mcp-server", "group-usage", "An authorized agent can use MCP to read the tokens spent on one ticket.", "components/BO-53.md#v1-53-b"],
  ["mcp-server", "shared-contracts", "MCP checks the selected operation’s version before routing a call from a saved tool list.", "components/BO-53.md#v1-53-a"],
  ["merge-queue", "pr-evidence-check", "Merge checks the evidence for the approved revision before queueing it.", "components/BO-11.md#design"],
  ["merge-queue", "work-claims", "Merge checks that the publisher still owns the work before submitting it.", "components/BO-11.md#design"],
  ["message-delivery", "group-chat", "Listeners check mentions in the original channel message before waking an idle agent.", "components/BO-50.md#design"],
  ["message-delivery", "group-runner", "Listeners identify which agent turn received the message before reporting delivery.", "components/BO-50.md#design"],
  ["notification-rules", "device-pairing", "The sender checks that the recipient’s device still has a valid pairing.", "components/BO-66.md#design"],
  ["pr-evidence-check", "group-testing", "Review matches test evidence to the pull request’s current revision and checker.", "integration/ASSURANCE.md#stop-false-greens-and-growing-test-debt"],
  ["project-runtime", "group-runner", "Gateway starts an agent for the selected project after checking its pause status.", "components/BO-37.md#design"],
  ["project-setup", "group-skills", "Setup previews the files for a chosen skill and hands approved edits to the skill manager.", "components/BO-54.md#design"],
  ["project-setup", "workspace-prewarming", "Setup previews what the project needs to prepare reusable workspaces.", "components/BO-54.md#outcome"],
  ["release-manager", "group-gateway", "Release verifies the target machine before checking the deployed version.", "components/BO-57.md#design"],
  ["repository-mirror", "event-journal", "The repository watcher publishes each new comment revision once for matching subscribers.", "components/BO-17.md#design"],
  ["run-snapshots", "group-runner", "History checks the original run record before reporting that an agent exited.", "components/BO-32.md#design"],
  ["spend-limits", "group-queue", "Budget checks the project’s weekly share before reserving part of a shared allowance.", "components/BO-25.md#design"],
  ["spend-limits", "group-usage", "Budget settles a stopped run against measured usage and releases the unused balance.", "components/BO-25.md#v1-25-c"],
  ["stream-deck", "shared-contracts", "A shortcut checks the current operation and rejects a key bound to an incompatible version.", "components/BO-76.md#v1-76-a"],
  ["ticket-details", "group-tickets", "Dashboard shows the pauses and blockers that still apply to the selected ticket.", "components/BO-59.md#design"],
  ["tui", "group-build-order", "Terminal opens the saved plan so you can find a ticket even when the project is offline.", "components/BO-52.md#v1-52-a"],
  ["tui", "conversations", "Terminal shows the saved conversation for the selected run without joining a live session.", "components/BO-52.md#design"],
  ["updates", "group-triggers", "A scheduled workflow checks each source before deciding whether an agent is needed.", "../../../spec/updates.md#check-for-changes"],
  ["updates", "research-spike", "Research checks what changed and whether the project could use the new capability.", "../../../spec/updates.md#investigate-a-change"],
  ["updates", "request", "The project owner decides whether to adopt a new feature through Request.", "../../../spec/updates.md#ask-the-owner"],
  ["verify", "group-testing", "Tests matches each report to the exact cases the project requires.", "../../../spec/verify.md#boundaries"],
  ["verify", "dashboard", "The optional Dashboard view shows saved checks for the selected project.", "../../../spec/verify.md#dashboard"],
  ["voice-conversation", "request", "Voice submits a spoken choice only after you confirm the current draft and question.", "components/BO-75.md#v1-75-b"],
  ["web-api-host", "request", "The API sends a confirmed choice to the matching Request under the responder’s permissions.", "integration/INTERFACES.md#four-library-examples"],
  ["web-api-host", "group-usage", "The API returns ticket usage only for the project the caller can read.", "components/BO-46.md#v1-46-a"],
  ["web-api-host", "event-journal", "The API replays missed project updates after reconnecting and stops when access ends.", "components/BO-46.md#v1-46-c"],
  ["workspace-prewarming", "host-capacity", "The prewarm hook reserves build capacity before preparing reusable setup files.", "components/BO-27.md#v1-27-b"]
]

export function productLinks(implementation, groups) {
  const owner = new Map(groups.flatMap(({ members, capability, name }) =>
    (capability ? [capability.id] : members).map(id => [id, name])))
  const pairs = new Set()
  const connected = new Set()
  const links = examples.map(([from, to, reason, source]) => {
    const a = owner.get(from), b = owner.get(to)
    assert(a && b && a !== b && reason.trim(), from + ' to ' + to)
    const key = a + '/' + b
    assert(!pairs.has(key), 'Duplicate product relationship ' + key)
    pairs.add(key)
    connected.add(a)
    connected.add(b)
    const [file, anchor] = source.split('#')
    const markdown = readFileSync(join(implementation, file), 'utf8')
    const headings = [...markdown.matchAll(/^#+ +(.+)$/gm)]
      .map(m => m[1].toLowerCase().replace(/[^a-z0-9 -]/g, '').replaceAll(' ', '-'))
    assert(headings.includes(anchor), key + ' missing source ' + source)
    return [from, to, reason]
  })
  for (const group of groups) assert(connected.has(group.name), 'Missing product example for ' + group.name)
  return links
}
