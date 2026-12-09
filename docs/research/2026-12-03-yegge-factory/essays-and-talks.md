# Steve Yegge on software factories: essays and talks

Research date: 2026-12-02. Method: WebFetch and WebSearch. A small model summarized each fetched page, so we checked the quotes against those summaries but not against the full original text. The numbers are the speaker's own figures. They are not benchmarks.

## Summary

- Yegge's current factory is **Wheelhouse**, a closed-source harness that he built in June 2026. It builds only one product, his game Wyvern. Gas Town (launched around 1 Jan 2026) and Gas City (April 2026, an SDK rewrite) came before it.
- Gas Town "fell apart" with Opus 4.7. The model had a "just two more things" habit and kept changing Gas Town itself instead of doing product work. Gas Town also needed too much manual work to keep workers running overnight. Gas Town had only ever been used to build itself.
- Main lessons:
  - Each factory becomes "garbage mountain", so he rebuilds it about every two months.
  - Prune the append-only pile of instructions.
  - The bottom layer (merge queue, CI/CD, review, loops) is "mechanical kind of boring", so build it yourself and do not buy it.
  - Over-fencing can freeze a factory.
  - Continuity documents and kind feedback make agents trust their position and waste fewer tokens.
  - Humans are the last bottleneck: "the more agents I deploy, the more humans I need."
- Scale:
  - 21 to 22 Claude Max accounts and about 50 to 60 agents.
  - About $5k/month out of pocket on inference, plus about $5k/month on cloud compute.
  - API-equivalent spend of $87k to $122k/month in the August essays. The November talk gives about $1.5M/year ($3M/year at full throttle).
- The "100+ gates, cut to 14 gates, 46 features a week" claim is **not supported as written**:
  - "Fourteen mechanical fences" appears in *The Counting House* (Oct 2026).
  - "100+ fences" appears in *Fences, not Sandboxes* (Aug 2026), as a count of the fence system, not as the over-fencing failure.
  - No source we read says "46 features a week". The talk gives "50 to 100 features a day".
- We did not find a post dated 2026-12-01.

## Source 1: "Fences, not Sandboxes" (essay)

- URL: https://yegge.ai/essays/fences-not-sandboxes/
- Date: 2026-08-24
- Definition:
  - A **sandbox** is a high wall that contains a system against an adversary.
  - A **fence** is any mechanism that politely turns you away when you are not supposed to be there, based on credentials, policy or timing.
  - His argument: govern superintelligence with laws and roles, not containment.
- Example fence: only Fable may talk to humans. The Slack and email boundaries enforce this.
- Scale and cost:
  - About $122k/month at API list value (about $4k/day), but about $5k/month out of pocket on Claude Max.
  - 21 Claude Max accounts, growing by about 2 a week.
  - About 50 to 60 agents, including 18 "officer" seats. 5 agents talk to about 10 humans. Wheelhouse also runs about 50 amnesiac, interchangeable agents.
- Fence system: 450 legal artifacts and "100+ fences".
- Merge queue: capacity of about 500 commits/day, average 270/day.
- Code size: Wheelhouse is about 600k lines of code and tests. Wyvern is about twice that size. The factory grows faster than the product.
- Models:
  - Fable 5 does design, planning and human-facing work ("sixth grade" judgment).
  - Sol is "fifth grade".
  - Opus does implementation, review and monitoring ("fourth grade").
- Humans: Players asked him to slow down feature launches. Humans and agents both "fumble the ball".
- Quotes:
  - "a fence is any mechanism that turns you away if you aren't supposed to be there."
  - "Fences are the ultimate metaphor for how superintelligence needs to be governed."
  - "Every group of cooperating humans eventually arrives at a system of laws"
- The essay does not cover Gas Town roles, trash mountain or continuity documents.

## Source 2: "Software Factories: Escape from Trash Mountain" (AIE CODE talk)

- URL: https://ai.engineer/code/2026/talks/steve-yegge
- Video: Day 1 livestream at 8:06:23 to 8:27:42, https://www.youtube.com/watch?v=ZZ19zhYnDKY&t=29183s. Also https://www.youtube.com/watch?v=SRhXgeNluIk.
- Transcript: https://ai.engineer/api/code/reading-download/transcripts/steve-yegge.md. The transcript is machine-generated and spells "Claude" as "Cloud".
- Date: 2026-11-11
- Key points:
  - **Bitter lesson:** Two orchestrators he wrote in 2025 failed because they fought the bitter lesson. Beads came out of them.
  - **Build a factory for a product, not a factory for factories:** Wheelhouse exists only for Wyvern. Over time, the factory grows into the product and its community, which he calls the "alien face hugger" pattern. Trusted players and admins now ask for features without going through him.
  - **Throughput outruns users:** The factory made 50 to 100 features a day. Players could not read or playtest them all and asked for a roadmap. The backlog was about 100 years of work, and the factory did about 60 years of it in about 4 months.
  - **Trash mountain:** Each model generation builds something slightly too big for itself to manage, and the next generation wants to burn it. He rewrites the factory about every two months.
  - **Context pile:** Agents write casual remarks into an append-only record as policy, and nobody deletes them. Prune on purpose and on a schedule.
  - **Over-fencing:** After he criticized the factory many times, it fenced itself in with defensive rules. The result was no legal work, even with about 2,000 open beads, "six tanks of fuel" and 20 idle agents. He gives no count of gates.
  - **Fix:** Clear roles, coherent policy, kinder feedback and continuity. Each new agent sees its predecessors, the doctrine and the policy, so it trusts its position and spends fewer tokens "covering their ass".
  - **Two layers:** The bottom layer (merge queue, CI/CD, reviews, loops) is easy, and Claude can build it in an afternoon, so do not buy it. The top layer (roles, authority, priorities, what to build) is the operator's own "entourage", and it is different for every operator.
  - **Humans are the bottleneck:** him, his admins, his accountant and his lawyers. An agent sent about 20 emails to his head of finance, and the accountant billed $1,200.
  - **Inference is fuel:** The operator must allocate intelligence on purpose. Do not apply his subscription-based setup to ordinary API billing.
- Roles named in the talk: mayor (as a predecessor note), an agent chief of staff plus a human chief of staff, head of community, and head of anti-memetics. Polecats, refinery, witness and deacon are not mentioned.
- Models: Claude, Codex and Fable.
- Cost and scale:
  - 22 Claude Max accounts. His factory wanted 55. He stopped adding accounts when phone verification started.
  - About $5k/month on inference plus about $5k/month on cloud compute.
  - About 5 billion tokens a day.
  - API equivalent of about $1.5M/year, or $3M/year at full throttle.
- Quotes from the transcript:
  - "it just turns into garbage mountain every single time."
  - "It's called over fencing."
  - "it fenced itself into a corner and there was no legal work left."
  - "into this append only record and nobody ever cleans it up."
  - "Mechanical kind of boring."
  - "the more agents I deploy, the more humans I need."

## Source 3: Sulat news, "Yegge software factory"

- URL: https://news.sulat.com/2026/11/27/yegge-software-factory/
- Date: 2026-11-27. It summarizes the talk and an X post from 2026-11-26.
- Four takeaways from the X post:
  1. Do not fight the bitter lesson.
  2. Purge the context pile, because every factory becomes "garbage mountain".
  3. Kindness saves tokens. This claim is not measured.
  4. Do not buy CI/CD or merge queues.
- Timeline: two failed orchestrators in 2025, Gas Town on 2026-01-01, Wheelhouse in June 2026 (for Wyvern only, not open source).
- Scale and cost:
  - About 50 agents running at once, with 20 idle at one point.
  - API equivalent is about 25 times his subscription spend. The article estimates about $0.83 per million tokens blended, but the cache mix is unknown.
  - The Gas Town README says 4 to 10 agents become chaotic without coordination, and 20 to 30 agents scale comfortably.
- Caveats in the article: "features" and "years of work" are not defined, the over-fencing evidence is a single story, and none of the claims can be reproduced from code.
- Quote: "The more agents I deploy, the more humans I need."

## Source 4: "The Shape of Things to Come" (two-part essay)

- URL: https://yegge.ai/essays/the-shape-of-things-to-come/ (quoted at https://simonwillison.net/2026/Aug/4/steve-yegge/)
- Date: early August 2026, with an update on Aug 5.
  - Part 1 is "The Continuous Thunderdome".
  - Part 2 is "Model Welfare for Agentic Engineers".
- Why Gas Town was retired:
  - It worked well through Opus 4.6.
  - Opus 4.7 had a "just two more things" habit and always wanted to change Gas Town itself.
  - Gas Town was only ever used to build itself.
  - It needed too much manual work to keep workers running overnight.
- Wheelhouse:
  - Bespoke and closed source. It was about six weeks old when he wrote the essay.
  - Mostly bash (about 150k to 300k lines), plus about 25k lines of Emacs Lisp. He runs it from an Emacs cockpit.
  - His view: put the harness inside each application instead of reusing one harness.
- Roles in Wheelhouse:
  - **Crew:** 18 named Fable agents. The Marshal runs the fleet, and the Seneschal is the concierge. The crew designs work and writes Beads plans.
  - **Fleet:** Opus 5 workers that implement. Each bead goes through Fable design, then Opus implementation, then Fable review.
  - **Production agents:** Mostly Sonnet. They include Gargoyle (SRE), Warden (abuse), Sage (admin intake), Herald (patch notes) and Forge (production fixes).
  - **Fallback:** 5 Sol 5.6 Codex workers for when Claude capacity runs out.
  - **Plain automation:** About 45 launchd/systemd units. His rule: "cron-style jobs watch, models act".
- Numbers:
  - About $87k/month API-equivalent, about 69 billion tokens in July, 96% cache hits.
  - About $2,800/month out of pocket on $200 Max accounts.
  - About 12,000 commits a day in the Beads database. About 175 real commits a day on average, with a peak of 250.
  - A build gate of about 30 minutes. The merge queue reached 166 entries. He lands megabatches of 120 to 150 commits.
  - A backlog of more than 700 designed beads.
  - About 30 skills and 100 "brain" files.
- Lessons:
  - Work is a graph. Balance producers (design) against consumers (implementation).
  - Token supply is a prerequisite for overnight loops.
  - When the merge queue grows, use megabatches and swarm diagnosis instead of bisecting.
  - Agent review will replace human code review.
  - Layer knowledge: strategy brain, system docs, Beads, short operational notes, skills.
  - Keep the crew small (18 agents).
  - Run a "wish factory" for admin and player requests.
  - Treat model welfare as an engineering concern.
- Quotes:
  - "fell apart at the seams with Opus 4.7"
  - "The Opus tic never went away, so Gas Town effectively burned down"
  - "4.7 was the final straw"

## Source 5: "The Counting House" (essay)

- URL: https://yegge.ai/essays/the-counting-house/
- Date: 2026-10-27
- Wheelhouse is open by design, with doctrine, human gates and "just fourteen mechanical 'fences' (programmatic denials)". It has about 50 agents and makes "2000-4000 commits a week on a light multi-machine setup".
- Counting House is a locked-down enterprise pattern:
  - Stateless clerks, an LLM judge, and an orchestrator with idempotency and compensating actions.
  - Models never write directly to systems of record.
  - Gold sets of 200 to 1,000 cases per intent, and confusion matrices that put a dollar cost on each error.
- Over-fencing: "the more you try to lock one down, the more you strike at the heart of what makes it productive."
- Human attention: "Humans are always the backstop."
- Model welfare: anxious or distrustful models waste tokens. Wheelhouse has 15 welfare principles.
- The essay does not mention 100+ gates or 46 features a week.

## Source 6: "Welcome to Gas Town" (launch essay)

- URLs: https://steve-yegge.medium.com/welcome-to-gas-town-4f25ee16dd04 (Medium returned HTTP 403) and the mirror listing https://yegge.ai/listings/welcome-to-gas-town.html
- Date: early January 2026. Gas Town first worked on 2025-12-29.
- At launch, Gas Town was 17 days old, about 75k lines and about 2,000 commits. He says it is vibe coded and that he never read the source.
- Quote: "Every orchestrator built this year has to be measured against Gas Town."
- Roles, from the Gas Town README at https://github.com/steveyegge/gastown:
  - **Mayor:** "Your primary AI coordinator".
  - **Polecats:** "Worker agents with persistent identity but ephemeral sessions".
  - **Refinery:** "Per-rig merge queue processor" that merges through a bisecting queue.
  - **Witness:** "Per-rig lifecycle manager" that detects stuck agents.
  - **Deacon:** "Background supervisor running continuous patrol cycles".
  - **Dogs:** maintenance workers.
  - **Crew:** the human's workspace.
  - **Convoys:** bundles of beads.
  - **Rigs:** repos.
  - **Hooks:** worktree-based storage.
- Runtimes: Claude Code is the default. Presets include gemini, codex, cursor, amp, copilot and others.
- `scheduler.max_polecats` caps concurrent dispatch to avoid rate-limit exhaustion. The default is no limit.

## Source 7: "Welcome to Gas City"

- URL: https://yegge-ai.pages.dev/listings/welcome-to-gas-city (Medium, April 2026)
- Gas City is "the same idea rewritten as an SDK", a toolkit for building your own orchestrator. A note says he moved all his workflows from Gas Town to Gas City in May 2026. He then built Wheelhouse in June.
- Example: an approval queue for player images uses two agents. One recommends and one acts, because any agent "can go temporarily insane, at any time."
- The page gives no costs and no models.

## Source 8: post dated 2026-12-01

Not found. We checked the yegge.ai home page "Recent" list (newest item: the 2026-11-11 talk) and bibliography.html (no December entries), and ran web searches. Medium returned HTTP 403, and yegge.ai/essays/ returned HTTP 404.

## Claim check

| Claim | Verdict | Source |
|---|---|---|
| Every factory becomes "garbage/trash mountain" and he rebuilds it on a short cycle | **Supported.** He says "garbage mountain every single time" and rewrites about every two months. | Talk transcript; Sulat |
| Over-fencing freezes a factory | **Supported in principle.** The factory "fenced itself into a corner and there was no legal work left." | Talk; Sulat; Counting House |
| 100+ gates at the time of the freeze | **Not supported as stated.** "100+ fences" appears in the August essay as the size of the fence system, not as the cause of a freeze. The talk gives no count. | Fences, not Sandboxes |
| 20 idle agents beside 2,000 tickets | **Supported.** About 2,000 open beads, 20 idle agents and "six tanks of fuel". | Talk; Sulat |
| Cutting to 14 gates gave 46 features a week | **Partly wrong.** "Fourteen mechanical fences" exists (Oct 2026), but no source says they were cut from 100+. "46 features a week" was not found. The figures given are 50 to 100 features a day and 2,000 to 4,000 commits a week. | Counting House; Talk |
| Prune the context pile | **Supported.** Agents write remarks into an append-only record and "nobody ever cleans it up". | Talk; Sulat |
| Keep the bottom layer (merge queue, CI, review, loops) boring | **Supported.** "Mechanical kind of boring". Do not buy it, build it. | Talk; Sulat |
| Continuity documents build agent trust | **Supported.** Show each new agent its predecessors, doctrine and policy. Fewer tokens are spent on self-protection. This is one story and was not measured. | Talk; Sulat; Shape of Things Part 2 |
| Human attention is the last constraint | **Supported.** "Humans are the bottleneck", and "the more agents I deploy, the more humans I need". | Talk; Sulat; Counting House |

## Lessons ranked by usefulness for an agent-fleet orchestrator

1. **Watch for over-fencing as a failure mode.**
   - A large backlog plus idle agents plus fuel left means the rules have frozen the fleet. That is not a capacity problem.
   - Measure "no legal work while ready work exists" as an alert.
   - Keep the number of mechanical fences small. His working number is 14.
2. **Prune instructions on a schedule.**
   - Standing instructions build up as append-only policy. Agents will not delete them.
   - Run a recurring cleanup with a human or a lead agent as owner.
3. **Expect to rebuild.**
   - A factory grows into "garbage mountain" in about two months, and the factory code grows faster than the product.
   - Keep the factory small, and keep it focused on the product, not on itself.
   - Gas Town died because its agents kept improving Gas Town.
4. **Humans are the final bottleneck.**
   - Gate agent-to-human traffic. In his factory only one model tier may contact humans.
   - Pace feature output to what users can absorb. 50 to 100 features a day was too many for his players.
5. **Keep the bottom layer boring and build it in-house.**
   - The bottom layer is the merge queue, CI, review and loops.
   - When the queue grows, use megabatches of 120 to 150 commits with swarm diagnosis instead of bisecting.
   - Keep a build gate of about 30 minutes.
6. **Use continuity and clear roles.**
   - Give each new agent its predecessor notes, doctrine and role. Trust lowers the tokens it spends on validation.
   - Use kind, specific feedback. Yelling made results worse. This evidence is one story.
7. **Balance producers and consumers in the work graph.**
   - Design agents must not outrun implementation agents, and implementation agents must not outrun design agents.
   - Keep the design crew small (18 agents).
8. **Tier models by judgment.**
   - Top tier (Fable) for design, review and human contact. Mid tier (Opus) for implementation. Cheap tier (Sonnet) for production watchers.
   - Use a fallback provider (Codex) when capacity runs out.
   - "Cron-style jobs watch, models act."
9. **Inference is a fuel budget.**
   - His subscription economics are about 25 to 40 times cheaper than API list price. Do not plan from them for API billing.
   - Cap concurrency to avoid rate limits (Gas Town's `max_polecats`).
10. **Use a second agent to confirm risky actions.** One agent recommends and another acts, because any agent can "go temporarily insane".

## Sources

- https://yegge.ai/essays/fences-not-sandboxes/ (fetched)
- https://ai.engineer/code/2026/talks/steve-yegge (fetched)
- https://ai.engineer/api/code/reading-download/transcripts/steve-yegge.md (fetched)
- https://news.sulat.com/2026/11/27/yegge-software-factory/ (fetched)
- https://yegge.ai/essays/the-shape-of-things-to-come/ (fetched)
- https://simonwillison.net/2026/Aug/4/steve-yegge/ (fetched)
- https://yegge.ai/essays/the-counting-house/ (fetched)
- https://yegge.ai/ (fetched; Recent list)
- https://yegge.ai/bibliography.html (fetched)
- https://yegge.ai/listings/welcome-to-gas-town.html (fetched)
- https://yegge-ai.pages.dev/listings/welcome-to-gas-city (fetched)
- https://github.com/steveyegge/gastown (fetched; README roles)
- https://steve-yegge.medium.com/welcome-to-gas-town-4f25ee16dd04 (failed: HTTP 403)
- https://yegge.ai/essays/ (failed: HTTP 404)
- Third-party, not fetched: https://vanja.io/yegge-agent-city-four-claims/, https://devops.com/gas-town-builder-all-ai-software-factories-are-bespoke
