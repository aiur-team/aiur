# Follow a ticket

The [homepage](HOMEPAGE.md) illustrates V1 proposals. Opening **Follow a ticket** advances through these [ten journeys](src/home/journeys.js) in order, independently of which train has just arrived. Each one visits all [six stations](src/home/stations.js). The ordinary background traffic takes shorter routes. No example starts an agent, creates a ticket, runs an experiment or spends money.

| Example | What appears on the pallet | What the work has to prove |
| --- | --- | --- |
| Space combat | A jet over a city | A hit plays exactly one sound after the flight, combat and audio work converges. |
| Live transit | A tram under an arrival clock | A stale feed cannot claim a live arrival or send duplicate alerts. |
| Perps DEX chain | Linked blocks with a confirmation mark | A simulated price outage blocks stale orders without changing paper balances. |
| Block tower | A stack of falling blocks | One drop increments the combo once, even if it clears two rows. |
| Wind Island | A wind turbine | The new landing page reuses the existing form and a double click requests one callback. |
| Rover kits | A solar rover | The cart and receipt agree on the optional panel and discount after a refresh. |
| Lunar observatory | A telescope | Both sides of midnight survive an export in different browser time zones. |
| Reef dives | A submarine | A held seat leaves inventory and the old API never implies a precise count. |
| Pocket synth | A keyboard | The final note survives an offline recording and WAV export in the browser. |
| Lighthouse alerts | A lighthouse | A restart during an outage does not page the operator again. A new outage still does. |

A text message can open a discussion or resume earlier context. Only audio prompts need speech tools. An image travels with the message and becomes an input to research through Artifacts. Tools from one component share a single segment with their combined duration. Use the same name, icon and guide as the card, once per story. These are selected examples of the work. A real implementation can revisit a component.

BO-70 and BO-71 are on hold. Keep the guided journeys and background factory within the public directory until the hold is lifted. A reviewer can answer the callback question in Request. The rover store runs its checkout test in a browser.

The [homepage check](scripts/check-homepage.mjs) validates all 30 story and input combinations. The [browser checks](tests/ticket-products.spec.ts) verify the original input, the four model stages and reverse movement. A label’s width illustrates its place in the sequence. It is not a performance estimate.

## Earlier shorter routes for design review

The following proposals explore [different ways to handle a prompt](../docs/research/2026-12-15-aiur-v1-component-review/implementation/integration/INTAKE.md), including work that ends in an answer. They remain available for comparison outside the guided tour.

## 1. Why is my dashboard stale?

**A question ends with an answer.** The user attaches a screenshot of a ticket stuck on “running” and asks why. The agent checks the project and finds an older saved observation. It can show the time of the last successful sync, the failed refresh and what it still cannot tell about the actual run. Opening the dashboard makes no GitHub call. Only offer a separately authorized refresh if useful.

- **See** the image arrive, a local observation return and an answer appear. The work leaves the line early.
- **Human decision** is unnecessary for a read. Text inside the screenshot cannot authorize a restart.
- **Proof** is a timestamped observation with its scope. No fabricated current state, new ticket or agent launch.
- [Dashboard findings](../docs/research/2026-12-15-aiur-v1-component-review/implementation/integration/DASHBOARD-READS.md) and [Freshness](../docs/research/2026-12-15-aiur-v1-component-review/implementation/integration/FRESHNESS.md)

## 2. Fix the signup button on narrow phones

**One small change takes the short route.** A marketing site visitor cannot tap the clipped signup button at 320 px. Reproduce it with the supplied screenshot and viewport. Look for an existing fix. One authorized agent reuses the design system, checks the phone and desktop layouts and delivers a preview.

- **See** one item bypass decomposition and extra workers. The preview shows the full button and its keyboard focus ring.
- **Human decision** is optional for spacing if the project permits that default. A later preference for a different layout opens one linked correction. Required design approvals still apply.
- **Proof** is that the button fits and is operable at the failing width, and the existing desktop layout still works. The preview is the promised delivery. Publishing it is a separate action.
- [When to wait](../docs/research/2026-12-15-aiur-v1-component-review/implementation/integration/REQUEST.md)

## 3. Make the goblin react when a sword lands

**Parallel work discovers a shared dependency.** A combat agent already owns hit detection. Animation and sound start separately. The sound agent can produce and inspect the clip but needs the actual event to time it. It finds the existing combat ticket, asks its owner for the event shape and subscribes to the promised result. No second combat implementation starts.

- **See** one request split into related jobs on two machines. A message crosses the line. The sound check finishes. Only integration waits. A preview PR can wake the owner, which rechecks the event and accepts it only if the step’s prerequisite is met. On a lost notification, reconcile against the current source.
- **Human decision** is only needed for a material ambiguity such as whether a shielded hit should react. Reuse a current design answer.
- **Proof** is a replay where an actual hit produces one animation and one aligned sound. A miss produces neither. Replaying the event cannot double the sound or launch another agent.
- [Converging work](../docs/research/2026-12-15-aiur-v1-component-review/implementation/integration/HANDOFFS.md)

**Recommended first storyboard.** Freeze one frame when the agent finds the existing combat work. Can a viewer tell which work continues, who is waiting and what will wake them? If that is unclear, simplify the illustration before adding another path.

## 4. Redesign the new-game screen

**A person changes the plan before implementation.** An image-capable Codex session supplies two mockups. The agent presents both and recommends the shorter path to a playable game. A creator who wants template discovery can choose the other direction. One current Command releases a Claude prototype. The creator can request a revision before handing the approved result to a suitable coding agent.

- **See** a Request arrive with the two options. Only the prototype waits. Sound work continues. A revision returns to the prototype once, preserving unrelated work. The same task can pass between models.
- **Human decision** binds the chosen mockup and revision. Viewing the preview, leaving a note or approving the design cannot release the product.
- **Proof** is an interactive preview that starts a playable project through the chosen path and preserves existing saves. Provider names illustrate roles. Check effective capabilities, permission and budget before delegation.
- [Early review](../docs/research/2026-12-15-aiur-v1-component-review/implementation/integration/HARNESS.md#decide-while-it-can-change-the-plan) and [Provider routes](../docs/research/2026-12-15-aiur-v1-component-review/implementation/launch/PROVIDERS.md)

## 5. Change the margin rule on a perps exchange testnet

**A combined check uncovers a mismatch.** Use synthetic balances. The risk engine and trading screen live in different repositories. Agree on a boundary example and units before parallel changes. The engine and screen pass their own checks. The combined preview rejects the boundary because the client rounds before applying the rule.

- **See** two independently verified outputs meet at an integration check. Compare each candidate with the known-good counterpart. If a merge group contains several changes, use bounded subdivision to isolate contributing revisions. A failure that needs both changes stays attributed to the interaction. Repair the affected branch and verify the new pair.
- **Human decision** fixes product policy up front. Keep the existing release gate. A testnet exercise has no authority over production or real funds.
- **Proof** names the exact pair of revisions and the results immediately below, at and above the boundary. Cross-repository publication needs an explicit compatibility and rollback order. A single repository's green queue cannot make two landings atomic.
- [Failure isolation](../docs/research/2026-12-15-aiur-v1-component-review/implementation/integration/BISECT.md) and [Queue options](../docs/research/2026-12-15-aiur-v1-component-review/implementation/integration/QUEUE.md)
