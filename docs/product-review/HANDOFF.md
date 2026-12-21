# V1 product review handoff

**Resume with [Runner](README.md#runner).** See the [full discussion](components/runner.md). No sign-offs. Follow the [recording instructions](RECORD.md) and [source index](README.md). Check the latest remote revision before writing.

## Guidance for the researcher across all components

The reviewer is sharing product goals and experience. These comments imply no criticism of the existing research, specifications or components. Check how well the current design meets the goals. Where it already fits, explain why and keep it. Where evidence shows a gap, describe the user impact and propose a proportionate change. The researcher has discretion over implementation details. Treat examples and preferences as context unless the reviewer explicitly makes a decision. No redesign, implementation authorization or sign-off follows from this guidance.

## Current position

Latest discussion — self-improvement for both product outcomes and factory behavior. Assess whether the existing BO-19 #9132 checkpoint can also detect missed intent in successful runs. See [Runner log](components/runner.md), implementation/integration/OPTIMIZE.md, BO-33 #9187 and BO-51 #9255. Reviewer suggests low-cost signals and sampling before deeper investigation. Include seemingly successful runs to catch blind spots. Separate reviewer proposed,  no monitoring or new service authorized. Runner stays open.

Latest reviewer goal — accept mixed feedback in chat or Request reviews. Keep the original worker focused. Route unrelated observations to an existing owner when possible, otherwise surface new work. Assess the full path across BO-15 #9117, BO-08 #9088–#9091, BO-07 #9085 and BO-50 #9253–#9254. See Runner notes for the screenshot example. No mandatory prompts or sign-off.

Latest discussion at Runner #9062 — known roles should load required guidance before work. BO-40 #9211 and AGENT-ROLES.md describe role mappings. Unexpected scope changes remain open. Assess reusing step selection alongside Intake #9088. At V1 c2f6c95 the code role now advises milestone pushes and the BO-01 cloud fixture shows time remaining on entry and resume. These update earlier findings.

Resume [Runner](components/runner.md) at BO-01 V1-01-A (#9061). Reviewed direct local reservations versus shared coordinated records at V1 c2f6c95. The shared storage backend remains a candidate. Latest concern — direct work can become invisible or duplicated. See [Runner](components/runner.md) for Intake #9088, Fleet #9207–#9208, Runner #9062 and Tickets #9069/#9093. Latest proposal for review — use Intake on scope growth and require a confirmed shared link before cross-gateway delegation. Preserve the local attempt as evidence. No automatic conversion or final storage choice found. See Runner log for BO-01, BO-08, BO-03, BO-07 and BO-09. No ticket-per-change rule. Clarified that BO-08 #9089 guards proposed tracker edits. No automatic detection of scope growth found. Reviewer cautions that enforcement can slow agents and increase complexity. Prefer guidance first. No mandatory handoff prompt approved.

## Interim checkpoint for the researcher

**Runner remains open.** Earlier discussion covered [BO-01, verification choice](https://github.com/aiur-team/aiur/blob/v1/docs/research/2026-12-15-aiur-v1-component-review/implementation/components/BO-01.md#L201). The reviewer is reading the spec and will steer the next question. Keep replies brief. [Chronological notes and examples](components/runner.md) cover the review through this checkpoint against V1 e5686e9.

**First research question.** The reviewer favors making every component formally verifiable by design while keeping execution of formal checks optional. They also want the factory to help other repositories produce verifiable code. Assess where the design already supports this and where it leaves a gap. Distinguish a checked model from evidence that its implementation follows that model.

- Start with [METHODS.md](https://github.com/aiur-team/aiur/blob/v1/docs/research/2026-12-15-aiur-v1-component-review/implementation/integration/METHODS.md), ASSURANCE.md and VERIFICATION.md in the same directory. The 20 conditional candidates and 58 direct checks describe verification choices. Those counts alone cannot establish which components are verifiable by design.
- Trace BO-01 #9063 through the Runner TLC study and the proposed cross-project skill. Explain what an implementer can verify about duplicate launches, what the provider must guarantee and what remains untested. Check discoverability in Runner and Tests docs.
- Review operational recovery separately. Can an agent see its budget and flag an underestimated task without rushed delivery or repeated starts? Can a second gateway safely resume from shared work after loss of contact? See BO-01 #9061–#9064, BO-03 #9069–#9071, BO-09 #9093/#9095 and BO-26 #9158.
- Keep language boundaries justified by concrete responsibilities. BO-13 handles whole-worker cleanup. No demonstrated need for a second Runner backend language. BO-20 #9134–#9135 already supports discovery without launch. Minor wording feedback is in the log.

## Existing context

- Review against the latest [V1 plan](https://github.com/aiur-team/aiur/blob/v1/V1.md). This review started from [the subscription, messaging and terminal changes](https://github.com/aiur-team/aiur/pull/9392).
- Start with one component. Explain what it does by itself before adding integrations. Minimize time to verified delivery, retries and intervention. Check the direct agent alternative.
- The [cloud study](https://github.com/aiur-team/aiur/blob/v1/docs/research/2026-12-15-aiur-v1-component-review/implementation/launch/CLOUD.md) distinguishes a provider capability from verified Aiur support. No API key requirement for eligible Claude or Codex subscription users. A missing reply is not permission to launch again.
- The terminal interface remains eligible at the end of the order. Phone and Watch remain on explicit hold.

## Decisions and open work

Favor frequent pushes to the working branch. Accept limited rework of unpublished changes and avoid syncing unfinished workspaces. Use the latest verified branch push as the recovery point once takeover is authorized. No push interval or timeout chosen. No Runner sign-off.

Reviewer direction across Aiur — favor functional design where practical, minimize redundant state and keep authoritative records at the appropriate layer and derive progress from facts. No formal style mandate or sign-off. The primary agent reconciles changes to the product.

## Return to the primary agent

Share the pushed revision, link to this file at that revision, component records, decisions, exact targets to reconcile and unresolved questions. Never infer sign-off from moving to another component.
