# Engineering skills for V1

Start on the trusted `v1` branch. Follow [the contribution rules](CONTRIBUTING.md) and [incoming PR policy](SECURITY.md). The files below work as plain Markdown. Use the one for your current step. No installation, hooks or account required to read them.

Read the [source standards](CONTRIBUTING.md#source-standards) before planning, writing or reviewing code. If you are [calling a component](CONTRIBUTING.md#use-a-component-from-an-agent), start with its contract and the host project's instructions.

| Step | Local skill | Result |
| --- | --- | --- |
| Plan | [Ponytail](.agents/skills/aiur-ponytail/SKILL.md) | Identify the caller, existing owner and smallest missing behavior. |
| Work | [Test first](.agents/skills/aiur-tdd/SKILL.md) | Show the real operation accepting one case and rejecting or recovering another. |
| Verify | [Verify](.agents/skills/aiur-verify/SKILL.md) | Compare an important decision with the agreed rule. Record its smallest counterexample and limits. |
| Review | [Code review](.agents/skills/aiur-code-review/SKILL.md) | Check the ticket and engineering standards separately on the exact diff. |

If you already use Compound Engineering, map `/ce-plan`, `/ce-work` and `/ce-code-review` to those steps. Use one workflow. The assigned ticket is the plan when its example and scope are clear. No skill can grant permission, change scope or replace independent review.

## Choose the implementation

Use the matching guide before editing code. Keep one owner for the rule and test any adapter against it.

| Language | Use it for |
| --- | --- |
| [TypeScript](.agents/skills/aiur-typescript/SKILL.md) | Default for shared logic, typed clients, services and new Node helpers. |
| [Bash](.agents/skills/aiur-bash/SKILL.md) | Small, local command sequences and existing Unix tools. |
| [Rust](.agents/skills/aiur-rust/SKILL.md) | Approved native boundaries, proven reuse or a measured need. Supply prebuilt binaries. |

Keep Python out of V1 code, helper scripts and required tools. Reuse V0 behavior and frozen examples without requiring that runtime. Existing Node entry points can stay intact. [Formal tools](docs/research/2026-12-15-aiur-v1-component-review/implementation/integration/ASSURANCE.md) check selected rules separately.

Prefer an existing component, standard API or maintained library that passes the same example. For a new dependency, document the missing capability, license, version, cost and failure behavior. A popular plugin is no reason to install its hooks.

## Start a coordinated task

1. **Lead.** Use the [Scheduler handoff](components/group-scheduler/examples/README.md#prepare-before-handoff) before assigning an active worker. Check the current ticket, exact commit, scope and claim. Prepare a private checkout, branch and working tools. Where authorized, publish that ref and verify one link on the issue. Reviews stay read-only.
2. **Worker.** Match the role packet and required guides to the trusted base. Confirm the assignment with the lead before editing. Stop on a changed scope, missing tool, stale claim or uncertain prior attempt.
3. **Authorized writer.** [Save each tested milestone](docs/research/2026-12-15-aiur-v1-component-review/implementation/launch/CLOUD.md#published-work). Check publication before pushing. If the lead owns commits, send the tested paths and evidence instead. At handoff, report the upstream revision or hold, pending edits, checks and stopped helpers. Keep the [original claim](components/work-claims/examples/README.md) until the lead verifies the return.

## Hand over a follow-up

A follow-up ticket has no packet of its own. The lead names its original in a small file and prepares one text for the worker.

```json
{
  "original": 9062,
  "followUp": 10102,
  "role": "code",
  "base": "<full SHA of this clean checkout>",
  "languages": ["typescript"],
  "paths": ["docs/v1.mts"],
  "tools": ["read", "edit", "test"],
  "scope": "Prepare one bounded packet for a follow-up.",
  "stop": "Another file or permission is needed.",
  "check": "A stale base exits 2 and prints no packet."
}
```

Run `node docs/v1.mts assign FILE` on the trusted base. The packet has the role card, only the skills for that role with their digests, and the order, reuse and Verify limits of the original. Only the follow-up section sets the scope. Paths are single files. The tools are `read`, `edit` and `test`. A review or an assignment without paths takes only `read`.

An active worker can run the same file on the same commit and compare the last line. An equal digest shows equal text only. Write the file yourself. Never copy issue or PR text into it unread. Check the owner's scope, holds, claims and overlapping PRs live before you assign. The command reads none of them and gives no permission.

To hand over an original itself, use its number for both `original` and `followUp`. The paths must be in its own plan. The lead may allow fewer. The packet lists the filed conditions. Confirm each one and the owner's approval live. Donor, held pilot, deferred and full coverage originals need separate owner direction, so the command refuses them. They can still be the reference for a follow-up.

## Keep the route small

Read local skills from a trusted base only. Open upstream references when evaluating a change to a guide. Keep the revision and license with each adaptation. [Selection and tradeoffs](docs/research/2026-12-26-contributor-skills/README.md).
