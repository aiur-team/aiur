# V1 product review handoff

**Resume with [Runner](README.md#runner).** See the [opening discussion](components/runner.md). No sign-offs. Follow the [recording instructions](RECORD.md) and [source index](README.md). Check the latest remote revision before writing.

## Guidance for the researcher across all components

The reviewer is sharing product goals and experience. These comments imply no criticism of the existing research, specifications or components. Check how well the current design meets the goals. Where it already fits, explain why and keep it. Where evidence shows a gap, describe the user impact and propose a proportionate change. The researcher has discretion over implementation details. Treat examples and preferences as context unless the reviewer explicitly makes a decision. No redesign, implementation authorization or sign-off follows from this guidance.

## Current focus

Resume [Runner](components/runner.md) at BO-01 Design. The reviewer asked why TypeScript can supervise provider CLIs without Bash. Node supports direct process and SDK calls. Rust remains optional for a demonstrated supervision gap. See BO-01 #9061–#9064, studies/shell/selection.md and the reuse guide linked in the log. Reviewer welcomes multiple languages where the boundary has a clear purpose. No need for two backend languages established for Runner. Distinguish BO-01 session evidence from BO-13 whole-worker cleanup. A prebuilt helper remains optional. Assess the process failure early and compare simpler options before adding it. No language decision requested. Current focus is formal verifiability in BO-01 V1-01-C line 201 (#9063). See [Runner log](components/runner.md) for the TLC study, METHODS.md and proposed cross-repository skill. Clarify whether every component needs a documented formally checkable rule even where running a prover is optional. Researcher should reconcile remembered design intent with current scope. Continue in short replies.

Open points include healthy overruns, worker deadline visibility and recovery under prolonged uncertainty. See BO-20 #9134–#9135 for independent discovery. Cross-component evidence and prior feedback are in the log.

## Existing context

- Review against the latest [V1 plan](https://github.com/aiur-team/aiur/blob/v1/V1.md). This review started from [the subscription, messaging and terminal changes](https://github.com/aiur-team/aiur/pull/9392).
- Start with one component. Explain what it does by itself before adding integrations. Minimize time to verified delivery, retries and intervention. Check the direct agent alternative.
- The [cloud study](https://github.com/aiur-team/aiur/blob/v1/docs/research/2026-12-15-aiur-v1-component-review/implementation/launch/CLOUD.md) distinguishes a provider capability from verified Aiur support. No API key requirement for eligible Claude or Codex subscription users. A missing reply is not permission to launch again.
- The terminal interface remains eligible at the end of the order. Phone and Watch remain on explicit hold.

## Decisions and open work

Use the latest verified branch push as the recovery point once takeover is authorized. No push interval or timeout chosen. No Runner sign-off.

Reviewer direction across Aiur — favor functional design where practical, minimize redundant state and keep authoritative records at the appropriate layer and derive progress from facts. No formal style mandate or sign-off. Add links to each component record and its latest takeaway. Call out cross-component effects, pending evidence and any decision that supersedes an earlier one. Keep the resume point and next question current. The primary agent reconciles changes to the product.

## Return to the primary agent

Share the pushed revision, link to this file at that revision, component records, decisions, exact targets to reconcile and unresolved questions. Never infer sign-off from moving to another component.
