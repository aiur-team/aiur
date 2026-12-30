# Check one supervised subscription turn

Use this only on an operator-controlled POSIX host with an approved, trusted checkout of the example. Run [the offline exercise](./NATIVE.md) first on this host. Stop if any scenario fails. Keep the same [approved client](./NATIVE.md#select-the-client-before-the-first-command) in `AIUR_CODEX_EXECUTABLE` and `AIUR_CODEX_SHA256` for every command here. Never use a `codex` launcher from PATH. No account is needed for ordinary tests.

## Check without submitting

Use a dedicated personal subscription profile with no other tools, instructions, custom settings or concurrent users. Create it outside all repositories and outside your usual Codex home. Choose private, owner-only directories. Use the official client to sign in as the operator. Never copy credentials between profiles.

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

The command repeats the preflight, reserves a single attempt under the profile's parent, installs Runner locally and checks again in the writer. It pins the provider and model, disables provider model fallback, requests a read-only thread with no execution environment and supplies just two host actions. The account observation must still be less than ten seconds old at dispatch. The 30-second deadline starts before the writer opens the thread. Elapsed time still counts if the wall clock moves backwards. The original caller loses the start reply on purpose. Two separate readers must recover the same completed turn without resubmitting.

A pass requires one submission, one clean writer exit, two host actions, a failing subject test, one report and two matching reads. Compare the source and report digests with the offline completion. Retain only the redacted summary, including CLI version and elapsed time. Provider transport retries and billing are outside this observation. Live interruption, other clients and general fleet dispatch need separate evidence.

Do not share profile contents, raw history or the private `qualification` directory. Its existence blocks a second attempt even after a crash. Keep it until a human reconciles the result. Sign out of the dedicated profile with the same executable when finished. Record sanitized results on [Runner acceptance](https://github.com/aiur-team/aiur/issues/9064).
