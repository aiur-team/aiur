# What Paperclip and Gas City can teach Aiur

**20 December 2026 · Source review only.** Keep Gas City in the [four-way demo](ABCD.md#four-fixed-approaches). Its smallest formula takes one coding assignment from claim through verification and commit. Paperclip is a strong candidate for a separate question about whether persistent assignments, recovery and spending controls reduce operator intervention. No entrants changed and no trials ran.

## What the star gap tells us

GitHub repository metadata at approximately 03:32 UTC on 20 December 2026. The links open each project. To refresh the snapshot, read `GET /repos/{owner}/{repo}` and record `created_at`, `stargazers_count`, `forks_count` and the retrieval time.

| Repository | Created in 2026 | Stars | Forks |
| --- | --- | ---: | ---: |
| [Paperclip](https://github.com/paperclipai/paperclip) | March 2 | 123,142 | 20,575 |
| [Gas City](https://github.com/gastownhall/gascity) | February 22 | 1,681 | 512 |

Paperclip had about 73 times as many stars. The [December 16 snapshot](../BENCHMARK.md#selection-and-popularity) showed a similar ratio. Repository creation dates do not establish when either project became public.

A plausible explanation is audience. [Paperclip’s March pitch](https://github.com/paperclipai/paperclip/blob/7e288d20fcda3f046b56186071dc62a38b71c4f3/README.md#L28-L46) offered a business owner a dashboard for engineers, designers and marketers. [Gas City’s April introduction](https://github.com/gastownhall/gascity/blob/0a79e9b8571ea73072b26d0cdd72579e5869821c/README.md#L1-L29) offered orchestration primitives to developers familiar with Gas Town. Neither these descriptions nor the counts establish why people starred the projects, how many teams use them or which ships faster.

## What to borrow

- **Wake once.** Paperclip [wakes an assigned worker](https://github.com/paperclipai/paperclip/blob/8a5ec56000630b068a71b665a8f641832a1a6b98/server/src/services/issue-assignment-wakeup.ts#L51-L71) with the issue ID and skips backlog items. Have [Message Delivery](../implementation/components/BO-50.md) correlate that event with the worker’s receipt before retrying.
- **Separate completion from delivery.** Gas City records a [step result and work outcome](https://github.com/gastownhall/gascity/blob/ceb401fc4e48e9f43960a6d7722cd67f6361fde2/internal/bootstrap/packs/core/formulas/mol-do-work.toml#L99-L129) separately. [Ticket Handling](../implementation/components/BO-09.md) needs independent artifact evidence before reporting delivery. A closed step can describe blocked work.
- **Reserve before dispatch.** Paperclip documents [delayed spending stops](https://github.com/paperclipai/paperclip/blob/8a5ec56000630b068a71b665a8f641832a1a6b98/README.md#L305-L312). [Spend Limits](../implementation/components/BO-25.md) must include in-flight exposure and refuse a hard limit it cannot enforce.

## What a fair single-worker comparison would require

[Gas City](https://github.com/gastownhall/gascity/blob/ceb401fc4e48e9f43960a6d7722cd67f6361fde2/README.md#L66-L107) can assign one worker in one rig. Its [minimal formula](https://github.com/gastownhall/gascity/blob/ceb401fc4e48e9f43960a6d7722cd67f6361fde2/internal/bootstrap/packs/core/formulas/mol-do-work.toml#L1-L12) uses the current directory without creating an isolated worktree. [Paperclip test-drive](https://github.com/paperclipai/paperclip/blob/8a5ec56000630b068a71b665a8f641832a1a6b98/doc/CLI.md#L195-L231) starts a foreground server with one CEO and no initial task. Its Codex route requires an API credential. A comparable route would [assign one issue](https://github.com/paperclipai/paperclip/blob/8a5ec56000630b068a71b665a8f641832a1a6b98/cli/src/commands/client/issue.ts#L301-L309) directly to a local worker with timers and further delegation disabled.

Match authentication, model, effort and permissions explicitly. Both [Paperclip](https://github.com/paperclipai/paperclip/blob/8a5ec56000630b068a71b665a8f641832a1a6b98/packages/adapters/codex-local/src/index.ts#L20-L41) and [Gas City](https://github.com/gastownhall/gascity/blob/ceb401fc4e48e9f43960a6d7722cd67f6361fde2/cmd/gc/codex_default_model_test.go#L45-L85) permit broad Codex defaults. Give each worker a disposable repository inside equivalent external isolation. Count setup and every wake. Time the identical task through the same independent verifier. Any new comparison requires [separate owner approval](ABCD.md#when-the-owner-asks).
