# How far can an owner steer Aiur today?

[Owner workflow](STEERING.md) · [Embedding a product](EMBEDDED.md) · [Request decisions](REQUEST.md)

**Evidence review · 16 December 2026.** Start with a short, owner-approved note beside the work. Link an example or a local skill only when the task needs it. An isolated V0 probe found that mentioning another game in a title could change the answer selected from project files.

Select the project and source revision explicitly. Let an agent interpret taste inside the permitted choices. Keep permissions, review requirements and the decision to wait distinct.

## What V0 already supplies

| Existing mechanism | Useful today | Limit for embedded use |
| --- | --- | --- |
| [Repository instructions][instructions] and [decision record][decisions] | Aiur asks its own agents to preserve product direction across sessions. A consuming repo can do this with a short local note and a link. | This convention relies on the reader. A decision about one product can become stale or be inappropriate for another. |
| [Prompt builder][prompt] | The cold prompt combines a workflow template, issue, shared guidance, skills and merge instructions. A project can point to its own [prompt file][prompt-file]. | A paragraph in that template costs context on every cold start. A game-specific preference needs a narrower audience. |
| [Skill mapping][inherited] and [inheritance tests][inherited-tests] | Project skill entries can replace matching user entries. An empty list removes an inherited entry. | Two hosts can have different inherited entries. [Config provenance][provenance] reports the loaded project file and omits the separate user file when that project file exists. It cannot establish the original author of each merged entry. |
| [Skill discovery][registry], [recommendations][recommended] and [dispatch][gate] | A matching lane, feature, epic, label or complexity can suggest a repo skill by path. A missing recommendation leaves dispatch open. | Duplicate names can resolve by location. `Skills only:` can clear recommendations. Remote workspaces skip this local skill gate. None of those mechanisms should determine authority. |
| [Settled answers][settled] and [tests][settled-tests] | A registered answer can save a repeat question. Re-review can ask again. Sensitive and irreversible choices have separate handling. | A soft preference is weaker than an answer. The daemon skips remote checkout files and can still check ticket or PR comments. See the scope probe below. |
| [Memory tracker][memory] | A local test tracker can exercise workflow behavior. | It provides no durable preference history. Reuse the host's existing private records for personal feedback. |

A V0 repo with an existing `art` lane could merge this fragment into [its configuration][agent-settings] and supply `.claude/skills/garden-art/SKILL.md` in the checkout. The optional skill can link one current example. Its presence says nothing about whether an individual worker read it.

```yaml
agent:
  skills:
    recommended:
      by_lane:
        art: [garden-art]
```

This is suitable for shared guidance. In a multi-game repo, use a game-specific selection or let the host supply the matching reference. A generic art label cannot distinguish two creators.

## Two checks against Aiur source

The probes loaded [Aiur][snapshot] modules directly with Elixir 1.19.5, OTP 28 and Jason 1.4.5. They exercise file lookup, prompt rendering and the delivery record. There was no provider, tracker call, live daemon, SSH connection or paid run.

### A title can change a settled answer

Both game folders answer “Which side?” for the same HUD identifier. A Sprint ticket selects the right side. Marking the worker remote returns no file match. Adding “Compare with Garden” to the local ticket title selects the **left** side, even though the Sprint label is unchanged.

[File matching][scope] accepts a segment in a label **or** the title, question or context. Both folders now qualify and the first sorted match wins. For V1, a reference to another game is comparison material. Require a selected scope before reusing an answer. If it is ambiguous, leave the answer unsettled.

### A cold recommendation can disappear on resume

One synthetic recommendation produced a **576-byte** cold skill block, a **0-byte** resume pointer and **0** recorded mapped skill bytes. The cold block includes generic instructions and the cue. These counts measure individual strings. Total prompt cost, token count and actual model recall remain unmeasured.

[Resume][resume] uses [mapped pointers][pointers]. [Delivery tracking][delivered] compares names. Editing the text of an already mapped skill under its original name produced no new inline block. Its pointer still existed. [Dispatch records][records] count mapped bytes and list recommendations separately.

For V1, check the selected reference when a step, project, user or revision changes. A worker switching providers can load a current cue on demand. Keep routine turns free of broad rescans. Test the rendered bytes and chosen outcome before claiming a saving.

### Reproduce the checks

Save this block as `probe.exs` outside the checkout. From `src/` with the locked dependencies available, run `DEMO=$(mktemp -d) mix run --no-start /path/to/probe.exs`. The scratch directory contains synthetic files only.

```elixir
root = System.fetch_env!("DEMO")
for {game, answer} <- [{"garden", "left"}, {"sprint", "right"}] do
  File.mkdir_p!(Path.join(root, game))
  File.write!(Path.join([root, game, "decisions.json"]),
    Jason.encode!([%{id: "hud", question: "Which side?", answer: answer}]))
end

# Compare the same question with different context.
read = fn labels, title, host ->
  Aiur.Commands.SettledAnswers.find(%{question: "Which side?"},
    %{labels: labels, title: title}, root, host, decision_files: ["*/decisions.json"])
end
%{answer: "right"} = read.(["game:sprint"], "Adjust HUD", nil)
nil = read.(["game:sprint"], "Adjust HUD", "remote")
%{answer: "left"} = read.(["game:sprint"], "Compare with Garden", nil)
IO.puts("right / no match / left")

# Compare cold and resumed skill blocks.
alias Aiur.AgentSkills.Preload
skill = %Preload.Skill{name: "hud", reason: "lane:art", path: ".claude/skills/hud/SKILL.md", description: "HUD taste"}
p = %Preload{recommended: [skill], max_bytes: 32_768}
true = String.contains?(Preload.prompt_block(p), skill.path)
"" = Preload.pointer_block(p)
%{skills_recommended: ["hud"], skills_bytes: 0} = Preload.dispatch_record(p)
IO.inspect({byte_size(Preload.prompt_block(p)), byte_size(Preload.pointer_block(p))})
alias Aiur.AgentSkills.Delivered
before = %{skill | text: "left", bytes: 4}
resume = %Preload{mapped: [before]}
:ok = Delivered.reset(root, resume)
after_edit = %Preload{mapped: [%{before | text: "right", bytes: 5}]}
"" = Delivered.newly_mapped_block(root, after_edit)
true = String.contains?(Preload.pointer_block(after_edit), skill.path)
IO.puts("same name does not trigger new inline text")
```

## What to borrow

| Reference | Evidence and decision |
| --- | --- |
| gstack | [Plan tuning][tune] separates inferred patterns from explicit per-question choices. The [helper][gstack] resolves project and global defaults. The [Claude hook][hook] handles marked questions and preserves one-way decisions. Borrow explicit tuning, inspection and reset. Avoid a profile score or a mandatory hook across providers. |
| Symphony | The [specification][symphony] expects repository workflow changes to affect future dispatch and retries, while existing sessions may continue. Adopt the distinction between published guidance and the revision a worker received. Avoid a watcher for standalone calls. |
| Gas City | [Packs][packs] keep prompts with their authors and import a durable source. Reference the owner directly. Consider packaging only once independent consumers need coordinated version updates. |
| Paperclip | [Bundle tests][paperclip] cover external sources, copying to managed storage and recovery from stale metadata. Managed editing can serve owners without Git access. Let the embedding application own that lifecycle and send a scoped reference. |

**Independent check.** With Bun 1.4.2, all 66 [gstack helper tests][gtests] passed on the pinned source with isolated state.

The helper returned these decisions for `ship-changelog-voice-polish` after setting Garden to `never-ask` through the `plan-tune` source.

| Same question | `--check` result |
| --- | --- |
| Garden after explicit preference | `AUTO_DECIDE` |
| Sprint in the same home | `ASK_NORMALLY` |
| Garden in a fresh home | `ASK_NORMALLY` |
| Garden in the original home after clearing the preference | `ASK_NORMALLY` |

A local project key alone cannot carry the owner's preference to a second machine. This check did not exercise a running agent or a sync service. All comparisons are design references. No third-party code was imported.

Reproduce in a clean checkout of the pinned gstack source with `bun test test/gstack-question-preference.test.ts` and this isolated helper check.

```sh
(
  set -eu
  unset GSTACK_STATE_ROOT GSTACK_HOME GSTACK_STATE_DIR CLAUDE_PLUGIN_ROOT
  HOME=$(mktemp -d)
  export HOME GSTACK_PROJECT_SLUG=garden
  pref=bin/gstack-question-preference
  id=ship-changelog-voice-polish
  "$pref" --write '{"question_id":"ship-changelog-voice-polish","preference":"never-ask","source":"plan-tune"}'
  "$pref" --check "$id"
  GSTACK_PROJECT_SLUG=sprint "$pref" --check "$id"
  HOME=$(mktemp -d) "$pref" --check "$id"
  "$pref" --clear "$id"
  "$pref" --check "$id"
)
```

## What would change the recommendation?

A plain repository note may already be sufficient. Compare it against one selected, revisioned reference using the same two conflicting games and one non-game project. Repeat after a provider handoff and one edit under the same name. Keep mandatory review unchanged in both conditions.

Reject either approach on a wrong-project answer or skipped required review. If direct instructions recover equally well with equal or lower interruption, prompt cost and time to verified delivery, drop the extra selection step. A host with private feedback or frequent concurrent edits can use its existing record instead.

[instructions]: https://github.com/aiur-team/aiur/blob/be8676b3be01919d599e82492bc8e64ec71921fc/AGENTS.md#operating-notes
[decisions]: https://github.com/aiur-team/aiur/blob/main/docs/research/product-decisions.md
[prompt]: https://github.com/aiur-team/aiur/blob/be8676b3be01919d599e82492bc8e64ec71921fc/src/lib/aiur/prompt_builder.ex#L36-L70
[prompt-file]: https://github.com/aiur-team/aiur/blob/be8676b3be01919d599e82492bc8e64ec71921fc/AGENTS.md#layout
[inherited]: https://github.com/aiur-team/aiur/blob/be8676b3be01919d599e82492bc8e64ec71921fc/src/lib/aiur/workflow.ex#L247-L267

[inherited-tests]: https://github.com/aiur-team/aiur/blob/be8676b3be01919d599e82492bc8e64ec71921fc/src/test/aiur/workflow_global_skills_test.exs#L38-L77
[provenance]: https://github.com/aiur-team/aiur/blob/be8676b3be01919d599e82492bc8e64ec71921fc/src/lib/aiur/config/provenance.ex#L126-L158
[registry]: https://github.com/aiur-team/aiur/blob/be8676b3be01919d599e82492bc8e64ec71921fc/src/lib/aiur/agent_skills/registry.ex#L20-L31
[recommended]: https://github.com/aiur-team/aiur/blob/be8676b3be01919d599e82492bc8e64ec71921fc/src/lib/aiur/agent_skills/preload.ex#L327-L353

[gate]: https://github.com/aiur-team/aiur/blob/be8676b3be01919d599e82492bc8e64ec71921fc/src/lib/aiur/agent_runner/skill_gate.ex#L23-L80
[settled]: https://github.com/aiur-team/aiur/blob/be8676b3be01919d599e82492bc8e64ec71921fc/src/lib/aiur/commands/settled_answers.ex#L19-L73
[settled-tests]: https://github.com/aiur-team/aiur/blob/be8676b3be01919d599e82492bc8e64ec71921fc/src/test/aiur/commands/settled_answers_test.exs#L28-L70
[memory]: https://github.com/aiur-team/aiur/blob/be8676b3be01919d599e82492bc8e64ec71921fc/src/lib/aiur/memory/tracker.ex#L1-L9

[agent-settings]: https://github.com/aiur-team/aiur/blob/main/website/docs-app/reference/configuration-agent.md#agent
[snapshot]: https://github.com/aiur-team/aiur/tree/be8676b3be01919d599e82492bc8e64ec71921fc
[scope]: https://github.com/aiur-team/aiur/blob/be8676b3be01919d599e82492bc8e64ec71921fc/src/lib/aiur/commands/settled_answers/files.ex#L15-L61

[resume]: https://github.com/aiur-team/aiur/blob/be8676b3be01919d599e82492bc8e64ec71921fc/src/lib/aiur/agent_runner/turn_prompt.ex#L16-L39
[pointers]: https://github.com/aiur-team/aiur/blob/be8676b3be01919d599e82492bc8e64ec71921fc/src/lib/aiur/agent_skills/preload/prompt.ex#L33-L56
[delivered]: https://github.com/aiur-team/aiur/blob/be8676b3be01919d599e82492bc8e64ec71921fc/src/lib/aiur/agent_skills/delivered.ex#L22-L41
[records]: https://github.com/aiur-team/aiur/blob/be8676b3be01919d599e82492bc8e64ec71921fc/src/lib/aiur/agent_skills/preload.ex#L172-L190

[tune]: https://github.com/garrytan/gstack/blob/6bcda130f10340fa84911fddfbcbe4474f95b8df/plan-tune/SKILL.md.tmpl#L35-L46
[gstack]: https://github.com/garrytan/gstack/blob/6bcda130f10340fa84911fddfbcbe4474f95b8df/bin/gstack-question-preference#L115-L180

[hook]: https://github.com/garrytan/gstack/blob/6bcda130f10340fa84911fddfbcbe4474f95b8df/hosts/claude/hooks/question-preference-hook.ts#L3-L21
[gtests]: https://github.com/garrytan/gstack/blob/6bcda130f10340fa84911fddfbcbe4474f95b8df/test/gstack-question-preference.test.ts

[symphony]: https://github.com/openai/symphony/blob/be10a1b79df723d6d7612b5651c8522704dafb2e/SPEC.md#L560-L578
[packs]: https://github.com/gastownhall/gascity/blob/7b8fe12c52201372714904511380f9d423a01ca2/docs/guides/understanding-packs.md#L47-L96

[paperclip]: https://github.com/paperclipai/paperclip/blob/88826b5bbc3239ab92defdacacbc62fbf8f36e8d/server/src/__tests__/agent-instructions-service.test.ts#L109-L184
