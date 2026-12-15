# Growth, churn and structure

**Summary.** The Elixir code grew about 12 times in under six months, from 1.6 MB to 19.3 MB. One month, October, holds 40% of all commits. The 500-line file gate stopped big files, but it did this by splitting them, not by changing the design. The result is 3,123 small files around one orchestrator process and one 100-field state struct. September research found that 35 of 36 candidate module boundaries form one dependency knot. Nothing since then shows that the knot is gone.

## Evidence

### Size over time (GIT, `git ls-tree -l`)

| Date | `.ex` bytes | `.exs` bytes | TS and Rust bytes | `.ex` files | AGENTS.md |
| --- | --- | --- | --- | --- | --- |
| 06-15 | 1.6 MB | 1.2 MB | 0.06 MB | 146 | 13.9 KB |
| 07-15 | 4.1 MB | 4.8 MB | 0.07 MB | 582 | 19.9 KB |
| 08-15 | 7.3 MB | 8.1 MB | 0.79 MB | 887 | 21.6 KB |
| 09-15 | 9.7 MB | 11.2 MB | 1.18 MB | 1,025 | 34.7 KB |
| 10-01 | 10.0 MB | 11.8 MB | 1.19 MB | 1,069 | 34.8 KB |
| 10-15 | 13.1 MB | 15.2 MB | 1.26 MB | 2,010 | 28.0 KB |
| 11-01 | 16.8 MB | 20.3 MB | 0.88 MB | 2,969 | 31.0 KB |
| 12-03 | 19.3 MB | 22.7 MB | 1.04 MB | 3,438 | 31.9 KB |

(The `.ex` file counts in this table cover the whole repo, including `packages/`.)

- `src/lib` today: 3,123 `.ex` files, 459,527 lines, 3,171 modules. Mean file size 147 lines.
- Tests: 3,135 test files, 546,922 lines. The tests are larger than the code. `src/test` is 47 MB, of which 24 MB is fixtures.
- Languages, tracked lines: Elixir 1.05 M (`.ex` 495 K, `.exs` 559 K), Markdown 225 K, Python 63 K, JS and TS 84 K, shell 30 K, Rust 1.3 K (9 files, all added 11-30 to 12-02). TS and Rust are about 7% of code lines, and their share fell from August to November.
- The `CONTRIBUTING.md` "Language cutoff" (since 11-29) says new features go in Rust or TypeScript, with Elixir for fixes and glue only. From 11-29 to 12-03, commits added 42,477 Elixir lines (`.ex`, `.exs`) and 4,691 Rust, TypeScript and JavaScript lines: 90% of new code is still Elixir.

### Churn (GIT, GH)

- Commits per month: Mar 18, Apr 2, May 298, Jun 417, Jul 522, Aug 635, Sep 195, Oct 1,824, Nov 491, Dec (3 days) 117.
- PRs created per month: Oct 1,988 of 4,265 (47%). Issues: Oct 2,427 of 4,336 (56%). 510 of the 649 open issues come from October.
- The `.ex` file count nearly doubled in two weeks (1,069 on 10-01 to 2,010 on 10-15). This is the file-split program under the 500-line gate (#3482, #3561), plus feature work.
- Hot files by commits touching them: `website/docs-app/reference/cli.md` 198, `configuration.md` 191, `packaging/npm/aiur-cli/libexec/aiur-engine.sh` 188, `src/lib/aiur/orchestrator.ex` 170, `.aiur/examples/config.example` 154, `agent_control_cli.ex` 143, `src/lib/aiur.ex` 140, `ci.yml` 129, `components.json` 121, `config.ex` 102, `dispatcher.ex` 100.
- About 26% of commits on `orchestrator.ex` and 29% on `orchestrator/state.ex` are repair-like by subject.
- Large merges from a long-lived `develop` branch: #1331 (269 commits), #1064 (241), #1972 (200, "Retire develop onto main"). 148 merge commits landed on main in August alone.
- Hot-file research (`docs/research/2026-10-11-hot-file-conflicts.md`, #4282) found `components.json` in 23 of 89 open PRs. #4295 split it into 64 files and #6285 split the docs. That fix worked: overlap fell to 1 PR by 10-25.

### Shape of the code

- **Orchestrator.** One GenServer (`src/lib/aiur/orchestrator.ex`, exactly 500 lines, 57 `handle_*` clauses). 303 files and 60,185 lines sit under `orchestrator/`. Its state struct (`orchestrator/state.ex`, exactly 500 lines) has 100 fields, including about 21 alert-latch fields and about 17 GitHub poll cursor and ETag fields. 15 modules still say they "execute inside the orchestrator GenServer process".
- **Largest areas** under `src/lib/aiur/` by lines: orchestrator 60,185 (301 modules), github 37,587, build_order 22,218, events 13,724, agent_runner 12,127, config 9,984, landing_watch 9,416, experiments 9,037, opencode 8,983, workspace 8,947, decision_store 8,630, run_telemetry 8,245. 423 entries sit directly under `src/lib/aiur/`.
- **Processes.** 208 `use GenServer`, 10 Supervisors, 5 DynamicSupervisors, 84 `Task.Supervisor` references, 42 `:ets.new`. All in one Mix application.
- **The file-size gate leaves a mark.** 17 files are exactly 500 lines, 93 are 480 to 500, 215 are 400 or more. There are 1,472 `defdelegate` lines. Tests are split with numbered names (for example `graphql_and_pagination_1_test.exs` and `_2`).
- **Nesting.** By directory: 838 files are 4 levels deep and 50 are 5 to 6 levels deep. By code: the deepest indentation in each file is used as a proxy. 232 files (7.4%) go deeper than the "nesting of at most 2 levels" rule in `CONTRIBUTING.md`. Extremes are `agent_runner/tool_executor.ex` and `orchestrator/issue_sync/{missing_labels,stranded_tickets}.ex`.
- **Duplication is low.** 352 of about 257,000 normalized 6-line windows (0.14%) appear in two or more files. The `github` area has the most (142). Copy-paste is not the problem.

### Earlier structural research and what came of it

- The September refactor research (`~/.aiur/research/refactor-2026-09-26/codebase/feature-boundaries.md`, in-repo synthesis `docs/research/refactor-2026-09-26/synthesis/`) found:
  - 35 of 36 candidate boundaries form one strongly connected component;
  - 320 of 2,123 cross-boundary edges point "upward" against a natural layering. Six edge classes cause most of them: direct calls to Alerts and RunTelemetry from every feature, lower layers calling the Orchestrator facade, Config validating by calling features, registries that name concrete adapters, and shared primitives inside features;
  - code had grown 4.4 times from 07-06 (58,684 lines) to 09-26 (260,300 lines).
- The follow-up U0-U9 program logged 378 files over 500 lines, added the file-size gate and split files. U8 acceptance (`docs/research/2026-12-02-u8-acceptance.md`) reads "acceptance incomplete". Only the Build Order renderer and offline analytics can be used on their own. Every daemon area is still "blocked by single-app compilation, process and session ownership, and boot ordering".
- `docs/research/2026-11-29-module-boundaries.md` confirms it: the whole daemon is one `:aiur` Mix app, and no daemon area can be imported alone. Separately usable today: `@aiur/contracts`, `@aiur/commands`, `@aiur/conversation`, `aiur-build-order`, `aiur-style`, and the voice packages.
- The knot and upward-edge counts were not measured again after September. No commit was found that inverts the six upward-edge classes.

## Cost

- Code size: 12 times larger in under six months; tests larger still.
- The file split nearly doubled the file count in two weeks without removing the shared state, so a reader now follows one behaviour across many 150-line files and `defdelegate` hops.
- Hot central files (`orchestrator.ex`, `state.ex`, `config.ex`) attract both features and repairs, so they conflict and regress together.

## Observations

- The operator's sense of "deeply messy and nested" is supported in one way and not another. Nesting in the code and copy-paste are moderate. The real mess is coupling: one process, one state struct, one app, and one dependency knot, now spread over thousands of files.
- A line-count gate measures file size, not coupling. It made the code look modular without making it modular.
- The code grew fastest in the months with the least review (May to July: 0 median reviews per PR). See [02](02-defects-and-fix-chains.md).
