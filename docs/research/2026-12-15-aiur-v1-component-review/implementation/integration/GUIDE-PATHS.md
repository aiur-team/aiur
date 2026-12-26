# Show how a component works

**Proposal for the public guides.** A visitor should be able to follow one task without learning package names first. Keep all 48 product destinations. [Verify](GROUPS.md#verify) shows one rule and its evidence. [Aiur](GROUPS.md#aiur) explains the proposed factory package. [Updates](GROUPS.md#updates) describes a planned comparison and owner decision. [Donate](GROUPS.md#donate) links to the existing owners it uses. It has a separate preview ticket and a guide of its own. A walkthrough explains how to use the product. The [component guides](../guides/) and the [published operations](../components/BO-56.md#v1-56-a) remain authoritative.

## Three levels

| Where | Reader question | What to display |
| --- | --- | --- |
| Component card | What can I accomplish? | One job, three actions, examples of product relationships, an input and a result. Keep the diagram compact. Show every relationship on the card. |
| Group guide | What happens when I try it? | One concrete walkthrough. Name who acts, where a choice changes the outcome, how to recover and who keeps the result. Distinguish optional paths. |
| Tool guide | Which operation can my app call? | Stable operation names, inputs and outputs, scope, capabilities, failure behavior and configuration. Preserve deep links from component names, aliases and bookmarks. |

Use one existing group and tool identity per route. Resolve visible labels and links from that projection. On a grouped card, link a step to its exact tool guide. On a single-tool card, the public guide contains the walkthrough. Keep the evidence and ticket links in their dedicated section. Label unreleased interfaces. A design diagram cannot certify a running release.

## Runner example

**Goal.** Reproduce a failing test. A read-only check can finish without starting an agent.

1. **Inspect.** [Capability Routing](../components/BO-20.md#v1-20-a) checks the chosen session and target. Return available, unavailable or unknown. Inspection alone produces no reservation, upload or launch.
2. **Identify.** For an approved run, [Runner](../components/BO-01.md#v1-01-a) reserves a key bound to one intent. A changed intent conflicts. An existing key returns to that attempt. Keep a direct record local. A coordinated attempt requires shared authority and current ownership.
3. **Check.** Confirm the working revision, required role guidance, allowed tools, holds, time and spending limits before disclosure or action. Explain any unresolved requirement and keep independent work available.
4. **Start and observe.** The adapter starts the admitted attempt once. Stream ordered progress. An accepted start with a lost reply returns to lookup by the same key. An empty lookup can precede a delayed start. Keep an unknown outcome unresolved.
5. **Finish.** Verify the actual output against the intended revision. Return the result, summary and exit status. The caller decides whether the ticket can advance. A worker's final message alone cannot close it.

Show a path to inspect and stop, a path to resume, and a distinct decision about direct or shared authority. Keep a link to the exact recovery action. Avoid implying a workflow engine, tracker or remote host is required for a direct call.

## Browser checks

Run the same layout checks on the homepage and guide for each active group. Test each direction including backward links and alternate stops. Follow the Runner route through a lost reply. Open a tool directly and go back to the same guide. A deep link must reach its original action or a documented successor.

- Keep labels readable after fonts load, at increased text size, during resizing and across tablet, phone and desktop widths. Wrap a path into a list when columns become cramped. Keep the sequence usable from the keyboard, with reduced motion and without hover.
- Verify source, destination, clearance and direction for every connection. Measure in viewport coordinates after layout. No line may obscure text, ride along a box or terminate at another node. Check arrowheads separately. Use equal gaps at equivalent ends.
- Check **Understand**, **Plan**, **Build**, **Review** and **Ship** with a card open and closed. Keep stage order and component identity independent of diagram direction. The dependency map shows product use. Engineering prerequisites belong to the implementation brief.
- Report coverage by group. Save the failing route, viewport, scale and image on regression. Review crowded examples by eye before changing a baseline.

Keep the control geometry in [UI](../components/BO-47.md#v1-47-d) when reused. Docs owns the story, destination and publication evidence. No new runtime renderer or cross-package dependency is required by these examples.
