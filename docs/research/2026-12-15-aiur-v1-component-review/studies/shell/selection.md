# Choosing a V1 implementation language

**17 December 2026 · Local experiment design.** Bash may implement an entire V1 command. The question for a CLI is whether it finishes a verified operation sooner than a fresh Node process, and what changes when the caller is already running. A Rust build is a separate deployment choice. Keep it as a measured comparator.

## Recommendation

Use Bash alongside Rust and TypeScript. Choose per operation after checking the caller and required host tools. The [78-component comparison](../../../2026-12-17-reuse-options/REPORT.md) records the primary approach, dependency impact and disproof cases. No choice is activated. The [earlier eleven-project study](README.md#how-much-is-bash) and [Git timing](launch.md) remain separate evidence.

| Bash role | Where it pays | What the package still owes |
| --- | --- | --- |
| Command | [TUI](../../implementation/components/BO-52.md) and [Session Launcher](../../implementation/components/BO-65.md). Write the standalone Unix command in Bash. No custom TypeScript or Rust process on that path. | Preserve the Aiur package, declared host tools and skill. The terminal viewer invokes the launcher only for permitted live focus. The launcher never owns agent recovery. |
| Local operation | BO-12 changed-file checks, BO-26 detached checkout, BO-27 native cache setup, BO-34 evidence collection, BO-43 packing and digest inspection, BO-55 source anchors, BO-57 rollout observation, BO-63 immutable read, BO-64 fixed preview command, BO-77 clean install smoke check. | Retain the typed, native or skill owner for all other work. Skip the script when an existing command would be equally usable. Do not install Bash transitively for other operations. |
| Optional shortcut | [BO-24 Model Registry](../../implementation/components/BO-79.md#interfaces) may open a local Claude Code chat using Bash or Zsh. | Verify the effective login before use. Never put credentials, route selection or spend permission in the shortcut. |
| No Bash needed | The other 65 proposals, including [Experiment Statistics](../../implementation/components/BO-61.md). This includes the first Agent Runner, Request and Message Delivery outcomes. | Prefer native tools, typed owners or just a guide. A pager or session selector cannot prove a worker received an instruction. |

**26 December decision.** Two commands, ten bounded operations and one optional shortcut cover 13 owners. The [V1 contributor rules](https://github.com/aiur-team/aiur/blob/v1/CONTRIBUTORS.md#choose-the-implementation) supersede the earlier plans to keep the statistics launcher and GitHub broker. Reuse their behavior in TypeScript. The login workflow belongs to Model Registry. A CLI surface or a V0 shell fixture alone does not imply new Bash work.

Three close calls stay with their existing owners. For Skill Directory a literal lookup can use grep, but a qualified name must still survive alias collisions. For Project Setup a script checking prerequisites cannot safely resume an interrupted install over a user edit. For PR Check the native attestation command verifies an artifact, while evidence still needs to match a trusted producer and attempt. Reconsider a whole Bash entry only when the caller's complete operation can be demonstrated with host commands and one failure replay. See [which checks apply to Bash](../../../2026-12-17-reuse-options/VERIFIERS.md#bash-and-native-commands).

**First useful comparison** when terminal work is authorized. Review [#9303](https://github.com/aiur-team/aiur/issues/9303) on a single supported host. Check the repeated open and wrong-root cases below against the existing launcher. For [#9260](https://github.com/aiur-team/aiur/issues/9260) try offline inspection with no multiplexer installed and replay a focus failure with the original selection. Either can stand alone. Keep the [current pilot](../../../../../V1.md) first.

The two command owners currently have Markdown scopes. A future approval needs a scoped path for a command, its package entry and a disposable consumer test. The ten operation recommendations likewise confer no extra write paths. The skill can still invoke the host directly. TUI and Research Spike move from skill only to skill-led when a helper supplies a repeatable check. Keep both direct and reuse options open for operator review. The previous effort ranges compare the original scopes. No time saving has been deducted or added to them.

## Before timing

- Primary case, BO-65. Read an existing detached session on a private local tmux socket. Require exact server, session, pane, live status and project path in a single record. Test a missing or prefix-only target and a different root. Replay after two concurrent create requests and a change of pane directory. Only the native tool creates a session. The reader never does.
- Secondary cases. Check an exact, literal line at the end of a saved 78-line guide index, then 8,192 lines to expose scaling. No ranking, fuzzy search, JSON or claim of full BO-42 parity. Require a missing literal to fail. Compare an additional Bash call to a single fixed-string grep against Bash builtins for these files.
- Compare fresh noninteractive Bash, optimized Rust, fresh JavaScript on Node (the runtime for emitted TypeScript) and JavaScript in the existing Node process. Same local input, no network, fixed locale and synthetic data. Include startup, I/O, validation and result status. Exclude fixture preparation, compilation, package installation and environment setup. No timed retries. Stop on an incorrect result. Run three warmups and 40 sequential matched blocks per workload. Rotate order then reverse it every full rotation.
- For the primary question, require a paired improvement over fresh Node of more than 10% in a one-sided exact sign screen at 5%, no worse p95, the same result and a successful negative and recovery replay. Each call has a five-second limit. Report all medians and p95 using nearest ranks. Secondary comparisons are descriptive only. One host and serial trials cannot establish independent samples, an end-to-end delivery gain or a platform guarantee.
- The first-command decision includes setup, supported systems, dependency footprint and failure behavior. A small difference can lose to a simpler existing path. Test a complete user request separately before claiming the factory is faster.

## Results

[Design committed before timing](https://github.com/aiur-team/aiur/blob/87158ae0f2ef5c751472ff859a52684ea4f88dc6/docs/research/2026-12-15-aiur-v1-component-review/studies/shell/selection.md) · [Harness](selection.mts) · [Samples in nanoseconds](samples.json) · [Calculator](compare.mts)

Each cell gives median / p95 milliseconds across 40 verified calls. A fresh Node process pays runtime startup. The resident column executes the same JavaScript directly in the harness.

| Workload | Bash | Bash calling grep | Rust | Fresh Node | Resident Node |
| --- | ---: | ---: | ---: | ---: | ---: |
| Inspect a detached pane | 8.78 / 17.30 | — | 8.36 / 16.19 | 55.08 / 118.74 | 5.56 / 11.23 |
| Find literal in 78 lines | 3.34 / 5.42 | 4.51 / 6.61 | 2.77 / 5.17 | 43.41 / 53.12 | 0.05 / 0.08 |
| Find literal in 8,192 lines | 42.65 / 64.29 | 4.94 / 9.78 | 3.03 / 5.88 | 48.82 / 76.84 | 0.48 / 0.99 |

**Interpretation.** Bash beat fresh Node by more than 10% in all 40 pane blocks, with a lower p95. The descriptive sign screen passes under its independence assumption. Rust was slightly faster at the median. For an installed tmux and one occasional Unix command, Bash avoids shipping a compiled binary for this small difference. From an existing Node application, call the native tool directly. Avoid a Bash loop for bulk text. One native search beat the loop on the larger fixture. These data establish neither a fleet speedup nor an implementation-time estimate.

**First attempt failed before timing.** On tmux 3.5a, `list-panes -t '=fix'` found a session called `fixture`. Treating that form as an exact session selector would allow a prefix match. With the same isolated server and `=fix:`, tmux refused the missing session. The harness keeps both cases and uses `=fixture:` in every timed arm. A missing target queried through `display-message` returned success with blank session fields. Require complete expected identity before attach. Reject ambiguous records, extra panes, stale IDs, dead panes and changed roots. Recheck the target at attachment.

Two clients raced to create one detached shell on an existing private server. One succeeded, one failed. Exactly one matching pane remained, including after its current directory changed. Every arm rejected a prefix and a mismatched expected root and recovered the intended row. This exercise used a fixed single-pane fixture with spaces. Server startup races, real terminal reattachment, profile validation, hostile paths, OS variations and host loss remain unverified. A server process number alone is insufficient on restart.

### Pager failure

On Linux with less 668 a missing file passed by name returned **0** with redirected output and a 37-byte diagnostic on stdout. The corresponding pseudo-terminal call returned **1**. Shell input redirection refused the missing file before starting less. A saved filename starting with a dash and containing a space worked through the same redirection. A safe viewer must also refuse untrusted control sequences and avoid optional preprocessors. This check tests input handling only.

```bash
(
  set -eu
  work=$(mktemp -d)
  cd "$work"
  export HOME="$work" TERM=xterm SHELL=/bin/sh LC_ALL=C
  printf '%s\n' repo-a/420 repo-a/42 repo-b/42 > './-saved graph'
  status=0
  LESSSECURE=1 less -F -X -- './-absent' > out 2> err || status=$?
  printf 'redirected exit %d\n' "$status"
  wc -c out err
  script -qec 'LESSSECURE=1 less -F -X -- "./-absent"' /dev/null </dev/null || echo "tty exit $?"
  if LESSSECURE=1 less -F -X < './-absent' > /dev/null; then exit 1; fi
  script -qec 'LESSSECURE=1 less -F -X < "./-saved graph"' /dev/null </dev/null > captured
  tr -d '\r' < captured | grep -Fx 'repo-a/42'
)
```

### Reproduce

Run from this directory. The first command needs only Node. A new sample uses Linux x64, an existing Rust compiler and a C linker, Bash, GNU grep and tmux on PATH with permission to use a private local socket. The recorded versions were Node 24.22.3, rustc 1.97.1, Bash 5.2.37, grep 3.11 and Debian tmux 3.5a-3. The tmux archive matched the signed Debian trixie index, SHA-256 `e6b6aa51780044e2c4a0e618c33f832b70ec80caa30303e6c254a0c851b5af78`. No production dependency or paid call is involved.

```sh
node compare.mts
node selection.mts > /tmp/aiur-local-language.json
node compare.mts /tmp/aiur-local-language.json
```

## Acceptance for a Bash package

- Prefer a direct command when no composition is needed. For an independently useful Bash command declare the minimum tested Bash and tool versions. Start with Bash 3.2-compatible syntax where practical, then test the actual supported hosts. Do not assume native Windows or an older macOS shell works. On unsupported hosts report the missing capability or use an already verified equivalent.
- Pack the actual executable with its shebang and mode in the component’s Node distribution. Test the installed command outside the monorepo with only declared tools. No postinstall downloads, implicit login shell, Cargo or extra daemon. Keep optional bindings thin. Check both clean success and missing-tool behavior. Preserve typed errors, grants, signals, cancellation and streams across every supported entry.
- Pass a fixed executable and quoted arguments. Never evaluate issue text or source project configuration. Use explicit checks for failed pipelines and individual effects. Separate diagnostics from data. Prefer fixed fields or validated machine output. Preserve opaque IDs as text and binary data in files or pipes. Refuse ambiguous delimiters. Do not parse structured documents with regular expressions.
- Run `bash -n`, ShellCheck in development and a real installed failure replay. Include whitespace, leading dashes, missing commands, interruption, partial output and a second invocation. Escalate the specific operation to a typed or native owner when proof requires durable transactions, reliable process supervision, unbounded data or multi-client policy. Keep the package stable.
