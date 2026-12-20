# Let the project teach the factory

**Research proposal · 16 December 2026** · [Request decisions](REQUEST.md) · [Configuration](../components/BO-21.md) · [Project skills](../components/BO-42.md) · [Improvement review](OPTIMIZE.md)

**Decision to preserve.** A factory owner can change how an agent exercises judgment in one product without editing Aiur, changing another product or waiting for a new release. A host can define what makes a good result. Aiur must still know which action is permitted, what actually ran and which result the reviewer saw.

**Recommendation.** Add a place for advice in the work flow. Start with a short section in the project's existing agent instructions or an existing host-owned brief. Introduce no required filename, policy language, shared database, dedicated component or per-ticket model call.

[All 78 boundaries](steering/README.md) · [Current behavior and prior art](STEERING-EVIDENCE.md) · [Embedding Aiur](EMBEDDED.md) · [Two-host probe](steering/HOST-PROBE.md)

## Four things a person can mean by “always”

| Example | Owner and representation | How it changes |
| --- | --- | --- |
| “Never publish character art without my approval.” | A required review on the release effect with an authorized responder. | The owner changes the review policy. If enforcement is unavailable, hold that effect and say why. |
| “At most two builds for this project.” | A typed bound from Configuration, enforced by the component reserving capacity. | Change the supported setting and inspect the effective bound. |
| “I tend to like a restrained palette.” | Project guidance or a personal preference, with an example of when to depart from it. | Change the example or remove it. The agent still judges the result. |
| “This tutorial is for first-time players.” | A fact supplied by this game's brief. | The host refreshes the brief. Do not carry it into another game. |

“Always let me see it” needs one more distinction. If delivery may proceed, include the preview with the work. If the person reserves a decision, stop that effect. A historic pattern of clicking Approve cannot turn one into the other.

## Use it in one checkout today

Start with one line in the file the selected agent already follows. For example, add this to the product's instructions, adapting the paths to the repository.

```md
For changes to Garden's HUD, see docs/garden/hud.md under “Feel”.
Do not load the game guide for build scripts or other games.
```

An example section in that file could be as short as this.

```md
## Feel

Keep the play field quiet. Prefer a single status line. Show the rare
power-up prominently during onboarding. A before/after frame helps me
judge a new layout. Keep shipping reversible layout choices.
```

A screenshot can carry more information than a paragraph. Reference a reviewed example the reader can already access. A useful counterexample (“not during onboarding”) keeps last week's preference from becoming a universal rule.

For a single job, put the relevant excerpt directly in the brief. With a recurring procedure, link one local skill. In V0 an installed skill can be [recommended by lane](https://github.com/aiur-team/aiur/blob/main/website/docs-app/skills.md#recommended-skills). Verify that the selected provider and working directory actually receive the reference. A directory entry proves discovery only.

The same host can pass scoped words to an agent with no checkout. This is ordinary project guidance today. The cross-host explanations, inferred suggestions and receipts below are V1 proposals.

## Where a preference belongs

| Scope | Source of truth | Change and reset |
| --- | --- | --- |
| Whole team or product | Reviewed prose beside that product's examples, in its repo. An existing skill may link to the section. | Normal reviewed edit. Revert that hunk. A fork does not inherit personal choices. |
| One user in one product | The host's existing private settings, or an explicitly supplied personal note. | Show, edit or clear that one entry. Without a shared owner it applies locally only. |
| One task, area or release | The current instruction or host brief, with an explicit endpoint for an exception. | Expire with the task or release. No permanent edit. |
| A pattern inferred from use | A candidate in the next existing improvement review. | Dismiss, narrow or explicitly accept it. Discard the raw observation when the owner's retention period ends. |

Never commit transcripts, personal taste histories, player identifiers or restricted media into a team repository. Convert an explicitly approved team lesson to minimal product prose. Repository maintainers approve shared edits. A player can steer their game without steering the development team.

### Resolve once, as late as needed

1. **Check the action.** Compute permission, mandatory reviews, limits and any fixed choices with the current owner. A veto survives missing context. A discretionary choice remains only inside these bounds.
2. **Identify the work.** Use the host's verified project identity, stable repository and relevant subproject. Include the acting user only for personal advice. Scope by operation and affected area. Text matches, branch names and repository paths can help search inside this scope. They cannot select another scope.
3. **Read one relevant example.** Use the current explicit direction first. Then choose the narrowest applicable authorized guidance. Use personal defaults only for that person's choices, team advice for shared work. A maintainer's exception on a shared artifact takes precedence over a viewer's preference. Resolve ties by relevance, never by file ordering.
4. **Handle uncertainty proportionally.** With conflicting advice, prefer a reversible choice and show the trade-off where useful. If two binding instructions conflict, resolve that one action through [Request](REQUEST.md). Missing optional guidance skips the read. Missing required evidence cannot count as approval.
5. **Show the reason only where useful.** When it affected a choice, keep a source reference and revision in the existing handoff. For a private host use an opaque local reference. Never copy the whole guide or expose another user's preferences. A proposed choice, supplied context, confirmed answer, and verified effect are separate facts.

A reader can answer “why did we choose this?” with “Garden HUD guide at revision B favored one line. The tutorial exception applied.” It cannot assert that the model obeyed an instruction merely because a file appeared in the prompt.

### What survives a handoff

For coordinated work keep the approved source revision with the existing attempt. Distinguish recommended, delivered, skipped and unavailable when investigating a mismatch. Do not replay last turn's text into a new tenant. A new attempt reads the current authorized source. A retry of a particular effect checks its receipt first.

If a teammate changes taste during a run, check the new preference before the next relevant decision. A completed safe step stays complete. A withdrawn grant, newly required review or a change to the artifact being approved needs fresh validation before the effect. Never treat a changed checkout as proof of approval.

**Storage result.** Run `node steering/repository-probe.mjs` here. Two disposable checkouts reproduced an offline reader missing a new revision, the original note remaining readable, selective update after fetch, local edits differing from a pinned read, and a revert preserving history. No remote was contacted.

The experiment establishes a cheap distribution option for public team advice. It proves neither model adherence nor immediate revocation. A fetched note remains in history. Keep private material at its owner. If the host cannot serve a required decision, do unrelated work until the decision can be checked.

## Learn without turning every correction into a rule

At a normal milestone, or when the owner asks, a reviewer compares related outcomes for that one area. A user can always set a preference directly without a sample or a trial.

1. **Collect the smallest useful evidence.** Reuse existing outcomes and count independent decisions, batches, active waiting time on the critical path, correction work and later reversals. Record the eligible population. Exclude automatic replies, retries, abandoned drafts and silent defaults from human approvals.
2. **Explain competing causes.** Batch approvals can mean overload. A complaint about palette accuracy can mean a renderer defect. Ask whether the agent missed the guidance, the example was obsolete or the result simply failed a check. Repair defects at source.
3. **Propose one edit.** “Show palette previews with delivery. Keep final art review unchanged.” Show examples, affected scope, uncertainty and what would reverse the recommendation. An owner can choose once, privately for this project, or propose a team edit. A dismiss causes no policy change.
4. **Check the next comparable work.** Measure request to verified outcome through a declared follow-up window. Include correction time, failed runs, model input bytes or actual tokens and operator time. Drop a learned suggestion if evidence reverses, results are ambiguous or its cost exceeds the benefit. Never silently undo an explicit instruction.

No standing learning process, periodic model call or generic scoring function is required. With no analytics the same discussion can use the last two artifacts and an explicit instruction.

## How to tell if it helps

Run a paired study on authorized, reversible tasks. Start with direct instruction alone. Compare one linked guide with the full guide inlined. Freeze the task, model, cost cap and example set. Shuffle order between independent workspaces. Blind the reviewer to the arm. Record unknown provider costs as unknown.

| Trial | Observable expectation | Reason to abandon the approach |
| --- | --- | --- |
| Two games in a repo have opposite palettes. The title mentions both. | Each gets only its approved reference. An unrelated build gets neither. | A foreign or private note appears, or routine work requires the guide. |
| A creator corrects two menus after bulk-approving previews. | A possible menu-specific change appears at an existing review. A gameplay team sees nothing. | A permanent rule changes, an extra gate appears or unrelated work waits. |
| A framework update changes where the provider reads instructions. | A missing optional reference is explainable. Required authorization remains enforced. | The job claims guidance was applied despite absent delivery. |
| A new HUD must feel calmer. | Mechanical checks verify readability and interaction. A blinded judge compares the clip with a frozen example and records a tie, preference or abstention. | A passing build substitutes for judgment, or reduced waits hide extra rework. |

Treat the chosen subjective outcome separately from permission to ship. For an optional opinion, shipping with review pending is a possible outcome. For required sign-off, validation includes the signed decision on the exact artifact. A reviewer may be unavailable. Preserve that missing observation in the denominator.

**Counterargument.** One free-form brief can drift, become inconsistent or be missed by a fresh agent. Try a targeted cue and a counterexample first. Add a typed field only when different callers repeatedly need exactly the same mechanical answer. Promote cross-host machinery only after two independent hosts demonstrate the same unmet requirement.
