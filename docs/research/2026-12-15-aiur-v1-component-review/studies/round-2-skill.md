[Study index](README.md) · Round 2 · 7 briefs · Research draft, 15 December 2026

# How little context is enough?

**BO-41 Skill Manager leads this study.** Two roles need the same work-start check. One can use a native capability. What is always loaded and what can stay optional?

**Return one shared result.** One entry point, actions, shared references and project overlays. Test discovery, delivery of required instructions and actual use independently.

**Compare** · [Matt Pocock’s skills](alternatives.md#matt) · [Agent Skills specification](alternatives.md#agents) · [Anthropic skill-creator](alternatives.md#creator)

The first method is primary. Other methods are checks. Peers share a question. Only the integration plan sets build prerequisites. The observations below describe the cited snapshots. The checks are proposed, and availability and performance remain unverified.

| Brief | Component | Lead method |
| --- | --- | --- |
| [BO-40](#bo-40) | Build Order | Test a skill first |
| [BO-41](#bo-41) | Skill Manager | Trace existing behavior |
| [BO-42](#bo-42) | Skill Directory | Test a skill first |
| [BO-54](#bo-54) | Project Setup | Test a skill first |
| [BO-55](#bo-55) | Research Spike | Test a skill first |
| [BO-56](#bo-56) | Documentation Site | Test a skill first |
| [BO-63](#bo-63) | Artifact Bridge | Test a skill first |

## BO-40

**Build Order** · Test a skill first · Trace existing behavior

Can the existing graph represent both prerequisites and conflicting file edits? Have an independent reviewer find unsafe parallel work in a sample epic.

**Starting evidence** · [Code or test](https://github.com/aiur-team/aiur/blob/76b23839e5a67f146054f27333208da62c83e291/packages/aiur-build-order/src/parse.js#L232-L256) · Aiur’s graph parser checks edge types and endpoints and distinguishes ticket dependencies from external gates.

**Failure to test** · An agent suggests doing two independent tasks in sequence, but both stay in the first wave until a prerequisite is recorded.

**Direct alternative** · Let a model decompose work and use its own graph view. Reuse a small graph validator for real blockers, cycles and ownership.

**Peers** · [BO-04](round-1-surface.md#bo-04), [BO-12](round-1-learn.md#bo-12), [BO-55](round-2-skill.md#bo-55), [BO-58](round-3-embed.md#bo-58)

**Compare** · [DoorDash Agentic Orchestrator](alternatives.md#door) · [GitHub Spec Kit](alternatives.md#spec)

**Prior skills** · [full-review-audit](https://github.com/its-everdred/skills/blob/d79730a0b7015c0bcd617c5889cb782e1d161e13/full-review-audit/SKILL.md) · [research-spike](https://github.com/its-everdred/skills/blob/d79730a0b7015c0bcd617c5889cb782e1d161e13/research-spike/SKILL.md) · [build-order](https://github.com/its-everdred/skills/blob/d79730a0b7015c0bcd617c5889cb782e1d161e13/build-order/SKILL.md) · [architecture-doc](https://github.com/its-everdred/skills/blob/d79730a0b7015c0bcd617c5889cb782e1d161e13/architecture-doc/SKILL.md) · [branch-cascade](https://github.com/its-everdred/skills/blob/d79730a0b7015c0bcd617c5889cb782e1d161e13/branch-cascade/SKILL.md)

## BO-41

**Skill Manager** · Trace existing behavior · Settle interfaces

Install one pinned skill and a shared reference on two providers. Update it without overwriting a local edit or loading unrelated instructions.

**Starting evidence** · [Code or test](https://github.com/aiur-team/aiur/blob/76b23839e5a67f146054f27333208da62c83e291/packaging/npm/aiur-cli/scripts/bundle-skills.cjs#L6-L21) · The CLI bundler selects directories starting with aiur- and requires four named skills before copying them.

**Failure to test** · Install one declared /aiur- skill on each target client. Reject a missing prefix, a duplicate action or an update missing its helper.

**Direct alternative** · Prefer native skill installation. Retain packaging checks only for missing scripts, version mismatches and content shared across agent tools.

**Peers** · [BO-21](round-1-surface.md#bo-21), [BO-42](round-2-skill.md#bo-42), [BO-43](round-1-surface.md#bo-43), [BO-54](round-2-skill.md#bo-54)

**Compare** · [Vercel skills CLI](alternatives.md#skillscli) · [Agent Skills specification](alternatives.md#agents)

**Prior skills** · [skill-sync](https://github.com/its-everdred/skills/blob/d79730a0b7015c0bcd617c5889cb782e1d161e13/skill-sync/SKILL.md)

## BO-42

**Skill Directory** · Test a skill first · Measure against native

Can an unfamiliar agent find a useful operation from the URL alone? Compare a concise index, an explicit skill and automatic discovery.

**Starting evidence** · [Code or test](https://github.com/aiur-team/aiur/blob/76b23839e5a67f146054f27333208da62c83e291/website/docs-app/reference/components.data.ts#L42-L62) · The documentation loader reads sorted component files from the registry and fingerprints their contents.

**Failure to test** · Add a second tool under /aiur-usage and verify that a saved operation still resolves identically while recommendations can change.

**Direct alternative** · Prefer an agent’s tool search when it can find the smallest useful operation from the project URL, including a valid no-match result.

**Peers** · [BO-20](round-1-run.md#bo-20), [BO-41](round-2-skill.md#bo-41), [BO-56](round-2-skill.md#bo-56)

**Compare** · [Matt Pocock’s skills](alternatives.md#matt) · [Vercel’s discovery experiment](alternatives.md#vercel) · [Backstage](alternatives.md#back)

**Prior skills** · [skill-sync](https://github.com/its-everdred/skills/blob/d79730a0b7015c0bcd617c5889cb782e1d161e13/skill-sync/SKILL.md)

## BO-54

**Project Setup** · Test a skill first · Settle interfaces

Prepare an existing repo with just a skill, then one package. Can a second setup explain and preserve local choices without rewriting unrelated files?

**Starting evidence** · [Code or test](https://github.com/aiur-team/aiur/blob/76b23839e5a67f146054f27333208da62c83e291/src/lib/aiur/init.ex#L51-L76) · The initializer asks which scope to use when it finds a global configuration but no repository-local one.

**Failure to test** · Select prewarming alone in a repository with another project’s global tracker settings and verify no tracker is activated.

**Direct alternative** · Prefer native project initialization and standard package commands. Keep a preview of consequential changes and avoid overwriting local choices.

**Peers** · [BO-21](round-1-surface.md#bo-21), [BO-41](round-2-skill.md#bo-41), [BO-42](round-2-skill.md#bo-42)

**Compare** · [Vercel skills CLI](alternatives.md#skillscli) · [GitHub Spec Kit](alternatives.md#spec)

## BO-55

**Research Spike** · Test a skill first

Which questions change scope across multiple tickets? Feed one shared answer to two fresh readers and compare their proposed interfaces.

**Starting evidence** · [Research or plan](https://github.com/its-everdred/skills/blob/d79730a0b7015c0bcd617c5889cb782e1d161e13/research-spike/SKILL.md#L15-L27) · The existing research skill separates settled decisions from proposals and asks authors to link evidence to affected decisions.

**Failure to test** · Give two fresh agents a superseded claim and require both to find the correction without Obsidian.

**Direct alternative** · Use native research and citations by default. Add a script only for a repeated evidence check the model cannot perform reliably.

**Peers** · [BO-40](round-2-skill.md#bo-40), [BO-41](round-2-skill.md#bo-41), [BO-12](round-1-learn.md#bo-12)

**Compare** · [DoorDash Agentic Orchestrator](alternatives.md#door) · [Matt Pocock’s skills](alternatives.md#matt) · [GSD Core](alternatives.md#gsd)

**Prior skills** · [full-review-audit](https://github.com/its-everdred/skills/blob/d79730a0b7015c0bcd617c5889cb782e1d161e13/full-review-audit/SKILL.md) · [research-spike](https://github.com/its-everdred/skills/blob/d79730a0b7015c0bcd617c5889cb782e1d161e13/research-spike/SKILL.md) · [architecture-doc](https://github.com/its-everdred/skills/blob/d79730a0b7015c0bcd617c5889cb782e1d161e13/architecture-doc/SKILL.md)

## BO-56

**Documentation Site** · Test a skill first · Measure against native

Start at aiur.team on a fresh project. Can an agent find the smallest useful example, its exact release and a reason to skip it?

**Starting evidence** · [Code or test](https://github.com/aiur-team/aiur/blob/76b23839e5a67f146054f27333208da62c83e291/website/docs-app/.vitepress/config.ts#L19-L38) · The existing documentation build switches products through VitePress and gives each product its own navigation and search index.

**Failure to test** · Rename an operation and require the old URL, updated skill instructions and generated index to resolve consistently.

**Direct alternative** · Generate reference material from package declarations with existing documentation tools. Keep curated onboarding and stable public links.

**Peers** · [BO-42](round-2-skill.md#bo-42), [BO-43](round-1-surface.md#bo-43), [BO-47](round-3-embed.md#bo-47)

**Compare** · [Vercel’s discovery experiment](alternatives.md#vercel) · [Agent Skills specification](alternatives.md#agents)

**Prior skills** · [architecture-doc](https://github.com/its-everdred/skills/blob/d79730a0b7015c0bcd617c5889cb782e1d161e13/architecture-doc/SKILL.md)

## BO-63

**Artifact Bridge** · Test a skill first · Trace existing behavior

Can a native reader, an authorized helper and a file export return the same revision? On a lost reply, verify the destination before retrying.

**Starting evidence** · [Code or test](https://github.com/its-everdred/skills/blob/d79730a0b7015c0bcd617c5889cb782e1d161e13/artifact-bridge/scripts/artifact-bridge.sh#L181-L196) · On timeout the bridge warns that an artifact may already have changed and advises checking before retrying.

**Failure to test** · Lose the reply after a successful update and verify a second helper cannot apply the same edit again.

**Direct alternative** · Bypass the bridge when the caller can access the exact artifact and revision directly. Never bridge around a refusal.

**Peers** · [BO-20](round-1-run.md#bo-20), [BO-41](round-2-skill.md#bo-41), [BO-55](round-2-skill.md#bo-55)

**Compare** · [Agent Skills specification](alternatives.md#agents)

**Prior skills** · [artifact-bridge](https://github.com/its-everdred/skills/blob/d79730a0b7015c0bcd617c5889cb782e1d161e13/artifact-bridge/SKILL.md) · [artifact-sync](https://github.com/its-everdred/skills/blob/d79730a0b7015c0bcd617c5889cb782e1d161e13/artifact-sync/SKILL.md)
