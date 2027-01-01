# Collision awareness: research handoff for Codex

**Your task:** research whether and how Aiur should make agents aware of overlapping work. Another research agent, Cloud-Aiurv1 (Claude), answers the same questions in parallel. You work independently, both push, and then you compare the two. Nobody builds anything before the owner has read the comparison.

## The idea

Several agents work on one project at the same time. Sometimes two of them change the same files, solve the same problem, or break each other's work with a merge. Today they often find out late. The owner wants agents to find out early and sort it out themselves.

## What the owner has said

These are the owner's wishes and doubts on 1 January 2027. They are direction, not proven facts.

- **Aware, not blocked.** The owner is nervous about stopping an agent from starting, or halting it midway, because another one works on a similar file. In most cases the agent should know and use its own judgement.
- **It must speed up parallel work.** The purpose is to avoid nasty conflicts and duplicate work. It must not slow development down.
- **A warning when a merge creates a conflict** feels important.
- **Khala is the channel.** It should be very easy for either agent to reach the other, through the cascade of communication options that its model and gateway allow, with the most efficient one.
- **For any project.** It is a general component for Aiur agents everywhere, not a tool for the agents that build Aiur.
- **No modules for every language.**
- **Agents control their alerts.** Think of an inbox of warnings that an agent can look at, or choose to be alerted on. Agents can change their listener settings.
- **Use the event bus, carefully.** Agents could subscribe to these events. The bus must not fill up with an event for every file or change. Think this part through.
- **Simple and proven.** No over-engineering. An A/B test should show that it helps before it is trusted.
- **Doubts about V0.** The owner doesn't remember asking for everything that V0 had here. Some of it may have been an agent's idea, and some of it may have caused slowdowns and useless context.

## Questions to answer

1. **What did V0 really have?** For each feature: what it did to an agent (hint, added context, pause, hold, refusal, rework), whether it was on by default, and when it was on `main`.
2. **Who asked for it?** Look for the owner's own words. "Kevin asked" in a ticket is only a claim by whoever wrote that ticket.
3. **Did it slow agents down?** Look at past research on why agents stopped or waited. Compare the cost of these features with the cost of real conflicts and duplicate work. Include the added context.
4. **What does V1 have already,** and what is only designed?
5. **Where should it live?** Part of an existing component, a subcomponent, or its own. Name the code that would really be reused.
6. **Which events, if any?** Who gets them, when, and how often. Compare with an agent simply asking when it wants to know. Estimate the volume for 10, 50 and 100 agents.
7. **How do two agents reach each other?** What Khala and the gateways offer today, and what is missing.
8. **What is the smallest useful version?** Say also what you would leave out.
9. **How would an A/B test prove it?** Measures, how to assign agents that affect each other, sample size from the real conflict rate, and when to stop.
10. **What is the best case for building nothing,** or only the merge conflict warning?

**Added on 1 January 2027, 2 questions.** They belong here because they also decide when an agent is stopped.

**Background.** After a landing, [a script](../../../components/group-scheduler/examples/continuation.mts) decides whether a worker may continue. It needs [one exact TypeScript compiler](../../../scripts/api-docs/inspect.mts) and holds the work without it. [TESTING.md](../../../TESTING.md) explains the installation. The donation setup doesn't, and the repository has no `package.json` at its root. The owner thinks the easiest win is to have every agent install the dependencies first: enforced by the Aiur process, or encouraged by a skill where that component is missing. That is an idea to test, not a result.

11. **Is "install dependencies first" enough?** Who would have to say it, and where: the Aiur process, the donation setup, a skill? What would be installed, where, and with whose consent on a contributor's computer? What about projects with other package managers or none? Which other holds stay after the installation?
12. **Should the script warn instead of stop when it is in doubt?** Compare the cost of a needless stop with the cost of wasted work that the checks and the review catch later. Include #10602, #10773 and #10797, which add or keep such holds.

## Where to look

A starting list, not a complete one. Look beyond it.

- **V0:** branch `main`. **V1:** branch `v1`. Cite the exact commit that you read.
- **Tickets that mention overlap or conflicts:** #8136, #8312, #8800, #8228, #8497, #9043, #9049, #10278, #10797.
- **V0 code:** `src/lib/aiur/overlap_reviewer*`, `agent_runner/overlap_prompt.ex`, `orchestrator/dispatch_policy/overlap.ex`, `landing_watch/conflict_update.ex`.
- **Past research:** `docs/research/`, especially `2026-10-11-hot-file-conflicts.md`, `2026-12-03-aiur-retrospective/` and `2026-12-15-aiur-v1-component-review/`.
- **V1 components:** `message-delivery`, `event-journal`, `work-claims`, `group-intake`, `notification-rules`, `attention-inbox`, `merge-queue`, `group-experiments`, `experiment-statistics`.
- **Khala:** the repository `aiur-team/khala`.

## Rules for both of us

- **Stay independent.** Don't read the other report, its branch or its notes before you have pushed your own. Don't share findings or a favourite design before then.
- **Research only.** No product code, ticket, workflow or live service changes, and no reservation of files.
- **Show the evidence.** Link every claim to a commit, file, ticket or measurement. Mark it as **measured**, **reported** or **guessed**. If there is no data, say so.
- **Look for the opposite.** For each main conclusion, name the strongest evidence against it.
- **Keep private things out:** no personal details, session contents, private paths or credentials.

## Same format for both reports

So that they can be compared. At most about 2,500 words.

1. **Recommendation** in at most five sentences, with your confidence: high, medium or low
2. **Answers to questions 1 to 12,** under those numbers
3. **The smallest version:** what it does, what it reuses, what it leaves out, and a rough size in files
4. **What would change your mind**
5. **Not found or not checked**

## Where to push

| | Branch in `aiur-team/aiur` | File |
| --- | --- | --- |
| Codex | `codex/collision-awareness` | `docs/research/2027-01-01-collision-awareness/codex.md` |
| Claude | `claude/modest-pasteur-d12pl6` | `docs/research/2027-01-01-collision-awareness/claude.md` |

Start from the current `v1`. Push the branch, but open no pull request and merge nothing. When you are done, write one line with the exact commit on [#10447](https://github.com/aiur-team/aiur/issues/10447), without your conclusions.

## Then: Codex compares both

Start once both reports are pushed. Write `comparison.md` in the same folder on your branch.

1. **Name the two exact commits** that you compare. Later changes don't count.
2. **Go through questions 1 to 12.** Where do both agree, where do they disagree, and what did only one of them find?
3. **Settle disagreements with the source,** not with the better argument. Open the cited code, ticket or data again. If it can't be settled, leave it open and say what would settle it.
4. **Be fair to both.** You wrote one of them, so name at least the strongest point where the other report is better than yours, and any error of your own.
5. **Agreement is not proof.** If both rely on the same source, say so.
6. **End with one recommendation for the owner:** build nothing, only the merge conflict warning, or the smallest version. Add the open decisions, in plain words.

Claude then checks the comparison once and posts only factual corrections. **After that the owner decides.** Until then nobody writes an implementation ticket.
