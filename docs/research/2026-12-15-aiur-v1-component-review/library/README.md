# Aiur V1 component library

This local review app maps 67 registry entries to 114 capabilities, then groups them into 78 proposed components and one internal helper. The 14 Open Game Maker proposals have their own review. All decisions start as proposals. Bookmarks and review notes stay in the browser unless you export them.

## Run the review

Use a full checkout and Node.js 22 or later. No package installation, daemon, credentials or tracker access is required. From the repository root, run

```sh
node docs/research/2026-12-15-aiur-v1-component-review/library/preview.mjs
```

Open the loopback URL printed after the checks. Append a fragment from the table to jump to a view. Stop the server with Ctrl+C. The server chooses a free port on each run. Export your review before stopping it, then import the JSON if the next session uses a different port.

| View | Fragment |
| --- | --- |
| Browse decisions and related capabilities | `#components` |
| Compare with the original capability list | `#original` |
| Inspect who owns each decision | `#consolidation` |
| Compare judgment with deterministic checks | `#spectrum` |
| Read the 10 shared studies | `#research` |
| Follow a task to its procedure and shared rule | `#guide/skill-routes` |
| Try one read-only procedure | `#guide/pure-skills/delta` |
| Export the 78 proposed investigation briefs | `#research/tickets` |
| Explore the dependency graph | `#build-order` |
| Export the factory trial worksheet | `#build-order/BO-05/handoff/trial` |
| Review consumer proposals separately | `#ogm` |

The trial worksheet starts with 30 empty assignments. It covers two small components, five approaches and three repetitions. It contains no measured speedup. Supplying a completed worksheet calculates comparison metrics locally. The checks use synthetic examples.

## Source and checks

- [Catalog](src/catalog.json) contains the original registry mapping, proposed groups, component audits, fleet references and consumer proposals. [Policies](src/policies.json) adds the shared interface, measurement, migration and review contracts.
- Edit skill procedures and shared rules once under `skillLibrary` in [policies](src/policies.json). Run `node scripts/skill-study.mjs --write` here to refresh the [study](../studies/skills.md). For conditional links between skills, see the [V1 hierarchy](../implementation/integration/SKILLS.md).
- [Study map](src/study-map.js) pairs the research questions with [sources](src/study-sources.js). [Build plan](src/build-plan.js) and [trial protocol](src/factory-trial.js) define the proposed work and comparison criteria.
- [Agent guide](src/llms.txt) describes the local records generated in `dist/`. Run the command above with `--check` to generate and validate them without starting the server.
- The builder uses the repository’s Aiur styles, graph renderer and dashboard fixtures. It shares icons and comparison sources with [the website](../../../../website/src/home/). Diagram checks read all 78 [component guides](../implementation/guides/), including the two deferred designs. The [44 public groups](../implementation/integration/GROUPS.md) organize 76 active tools. The review keeps every original ID and renders its own settings. It only writes to this directory’s ignored `dist/`. The public site does not serve the review app or its exports.

The Khala screenshot loads from a pinned public test fixture. Two scenarios based on private consumer evidence are generalized. The dashboard reference links to its published design notes. Verify the pinned source revisions and current releases before relying on any proposed operation.
