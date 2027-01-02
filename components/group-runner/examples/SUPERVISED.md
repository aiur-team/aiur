# Check one supervised turn

Use this only on an operator-controlled POSIX host with an approved, trusted checkout of the example. Run [the offline exercise](./NATIVE.md) first on this host. Stop if any scenario fails. Keep the same [approved client](./NATIVE.md#select-the-client-before-the-first-command) in `AIUR_CODEX_EXECUTABLE` and `AIUR_CODEX_SHA256` for every command here. Never use a `codex` launcher from PATH. No account is needed for ordinary tests.

| Route | Use it for | Funding |
| --- | --- | --- |
| **Default** | A dedicated profile. Nothing else is approved. | Included use only. Spendable credits hold. |
| **[Approved test](#use-an-existing-setup-with-an-explicit-approval)** | One test that the owner explicitly approved on an existing setup. | What the approval names. Credits stay `metered` and are never reported as included. |

An account, a positive balance, a ticket or this document approves nothing. A missing or unusable approval holds. It never falls back to the other route.

## Check without submitting

Use a dedicated personal subscription profile with no other tools, instructions, custom settings or concurrent users. For this default route, create it outside all repositories and outside your usual Codex home. Choose private, owner-only directories. Use the official client to sign in as the operator. Never copy credentials between profiles.

```sh
umask 077
trial=$(mktemp -d)
export AIUR_RUNNER_PROFILE="$(cd "$trial" && pwd -P)/codex"
mkdir -m 700 "$AIUR_RUNNER_PROFILE"
CODEX_HOME="$AIUR_RUNNER_PROFILE" "$AIUR_CODEX_EXECUTABLE" login
node components/group-runner/examples/native.test.mts --check-subscription
```

The sign-in command runs the file without the digest check, so compare the digest yourself first. The check asks the approved App Server for account kind, connected tools, default model and limits. It opens no thread and sends no prompt. The server can contact the provider, refresh the dedicated account and write local state. Keep the profile and its parent private.

| Result | Meaning |
| --- | --- |
| `held`, exit 2 | No turn submitted. Resolve the stated reason before any new check. |
| `eligible`, exit 0 | No turn submitted. The most recent observation permits an operator decision. |
| `unverified`, exit 1 | A start may have reached the provider. Keep the reservation and investigate locally. Never retry to find out. |

Require a supported personal ChatGPT plan, no MCP servers, one visible default model, ordinary usage allowed and one matching Codex allowance. Each reported window must have more than 20% left and extend beyond the 30-second deadline. Require an explicit zero balance. Reject spendable credits, missing balances, ambiguous providers, incomplete pages and stale replies. These deliberately narrow thresholds apply to this exercise only.

## Submit once

Only use the following command with current permission for this one synthetic turn, exclusive use of this profile and independent confirmation that the provider cannot switch to paid usage. An allowance snapshot cannot guarantee billing. If in doubt, stop after the check. Never pass this flag just to get past a hold.

```sh
node components/group-runner/examples/native.test.mts --supervised-once --no-paid-fallback
```

The command repeats the preflight, reserves a single attempt under the profile's parent, installs Runner locally and checks again in the writer. It pins the provider and model, disables provider model fallback, requests a read-only thread with no execution environment and supplies just two host actions. The account observation must still be less than ten seconds old at dispatch. The writer has up to 60 seconds to hash and connect the client. The full 30-second deadline starts after that and before the account check, the thread and the turn. Time lost in the setup never shortens the turn. Time lost afterwards does. Elapsed time still counts if the wall clock moves backwards. The original caller loses the start reply on purpose. Two separate readers must recover the same completed turn without resubmitting.

A pass requires one submission, one clean writer exit, two host actions, a failing subject test, one report and two matching reads. Compare the source and report digests with the offline completion. Retain only the redacted summary, including CLI version and elapsed time. Provider transport retries and billing are outside this observation. Live interruption, other clients and general fleet dispatch need separate evidence.

## Use an existing setup with an explicit approval

This route needs no separate account, new sign-in, zero balance or empty folder. It needs the owner's current approval of this one test and proof of the settings that are really in effect. Put the approval in its own private folder, outside the setup and all repositories.

```sh
umask 077
trial=$(cd "$(mktemp -d)" && pwd -P)
mkdir -m 700 "$trial/approval"
# Write $trial/approval/approval.json with the fields below. Use real, resolved paths.
node components/group-runner/examples/native.test.mts --check-subscription --approved-test "$trial/approval/approval.json"
node components/group-runner/examples/native.test.mts --supervised-once --approved-test "$trial/approval/approval.json"
```

| Field | Value |
| --- | --- |
| `reference` | Where the owner gave the approval. No secret. |
| `route`, `funding` | `codex-credits` with `metered`, or `codex-subscription` with `subscription`. |
| `maximumCredits` | The approved credits. Use `0` with `subscription`. |
| `automaticTopUp` | `false`, after you checked that it is off. No reply shows this. |
| `expiresMs` | Unix milliseconds, at most 24 hours ahead. It must cover the whole turn. |
| `profile`, `folder` | The existing Codex home and the approval's own folder. |

All eight fields are required and no other is allowed. The file is the operator's statement. Runner checks that it is complete, current and unchanged up to the send. **It can't check who wrote it.** Its digest becomes the limit of the saved attempt. The attempt is reserved next to the approval's folder and blocks a second one there.

**The balance must be finite and no higher than `maximumCredits`. That is no cap for one turn.** Nothing in the request limits what a turn uses or chooses between the plan and credits. All allowance rules above still apply, so a plan with no room left holds even with credits.

**Settings are read from the running client,** started with the exercise's own restrictions: managed requirements, effective settings with their sources, hooks and skills. They are read again after the thread opens. A change to `config.toml` or the approval after that also stops the send.

| Held | Examples |
| --- | --- |
| Not as the exercise requires | Another provider or login method, web search, a tool feature that is on, analytics |
| Adds tools, commands or instructions | A tool server, hook, notify command, custom address, extra instructions, a skill that did not ship with the client |
| Another source | A managed, project or system setting, a selected settings profile |
| Can't be proved | A missing or partial reply, an unknown setting, a `rules` folder, an `AGENTS.md` or `instructions.md` in the Codex home |

The hold names the setting and never its value. Model, reasoning and display choices pass. A higher reasoning effort in the setup can use more credits.

The summary keeps three things apart. `expected` is the approved funding. `balanceChange` is what the whole account gained or lost, read by a fresh client after the proof is saved. `actual` is always `unknown`: other sessions and late charges also move the balance, and an unchanged one does not prove free use. Reconcile it with the account's own records.

These settings checks were only tested with simulated replies. Confirm with `--check-subscription` on the intended client, which sends no prompt. If the client still reports a tool server despite the exercise's empty list, the check holds.

## Afterwards

Do not share profile contents, raw history or the private `qualification` directory. Its existence blocks a second attempt even after a crash. Keep it, and the approval, until a human reconciles the result. Readers need both. On an existing setup the test thread also stays in that Codex home's history. When finished, sign out of a dedicated profile with the same executable. Leave an existing setup signed in. Record sanitized results on [Runner acceptance](https://github.com/aiur-team/aiur/issues/9064).
