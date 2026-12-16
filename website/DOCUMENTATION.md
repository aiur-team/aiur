# Maintaining the component library

The marketing page at `/` and the handbook at `/docs/` share the Aiur theme. Build the site first because it clears the output directory. VitePress then writes to `website/dist/docs`. The interactive [research workspace](../docs/research/2026-12-15-aiur-v1-component-review/README.md) runs separately.

## Which page to edit

| Path under /docs/ | Owner |
| --- | --- |
| `/`, `v1/quick-start` | [V1 landing page](docs-app/components/Start.vue), delivery map, category links and first steps. |
| `v0/` | [V0 landing page](docs-app/v0/index.md). Legacy guides and API references keep their original paths. |
| `guide/`, `reference/`, `concepts/`, `apis/` | Shipped behavior. Keep the current command and installation caveats here. |
| `reference/components` | Existing product registry and release details. Preserve the route and its fragments. |
| `components/`, `components/matrix`, `components/graph?focus=BO-15` | V1 proposals. [Directory](docs-app/components/Directory.vue) and [graph](docs-app/components/Graph.vue) consume the same projection. Keep query parameters shareable. |
| `components/request` and peers | [Dynamic paths](docs-app/components/%5Bcomponent%5D.paths.ts) generate static Markdown for every BO ID. Label proposed bindings explicitly. |
| `components.json` | Machine-readable summary and evidence built by the [site config](docs-app/.vitepress/config.ts). The earlier registry stays at `directory.json`. |
| `v1/` | [Architecture and decision guides](docs-app/v1/). The roadmap and decisions include their research sources directly. |

### Route compatibility

The landing heading retains `/docs/#overview`. Six bookmarks into sections of the former home page redirect to the same fragments at `/docs/v0/` on page load. The [site config](docs-app/.vitepress/config.ts) handles those fragments because browsers omit them from HTTP requests. Keep the V1 and V0 navigation links on both versions. The previous `concepts/what-is-aiur` redirect now points to the V0 overview.

## Updating the evidence

Follow the [audit instructions](../docs/research/2026-12-15-aiur-v1-component-review/audit/README.md). The [projection](docs-app/scripts/audit.ts) joins the stable plan and catalog to the findings. Change estimates there by editing the corresponding JSON finding. The generated [report](../docs/research/2026-12-15-aiur-v1-component-review/audit/REPORT.md) must match that join. The VitePress local search splitter indexes dynamic routes explicitly. Review field selection in the splitter, the component template and the JSON export before adding data. Keep private notes and browser state out of all three.

[Guide records](docs-app/components/profiles/) own the value statement, walkthrough, rationale, dashboard example, data, suggested measurement and sequence labels for each stable identifier. [The join](docs-app/scripts/profiles.ts) validates the records against the implementation plan, capability owners and pinned sources. Edit the plan for a change in scope, interfaces or decision authority. Keep observed measurements separate from proposed ones.

Use [InterfaceArt](docs-app/components/InterfaceArt.vue) for proposed views with example data. Other guides render [SequenceChart](docs-app/components/SequenceChart.vue) with three participants and four messages. Check both light and dark themes at phone and desktop widths. Confirm arrow ends align with participant lifelines and that text remains readable without a horizontal scroll.

## Check a change

After installing the style package, website and docs dependencies as in [website CI](../.github/workflows/website.yml), use the following from the repository root with Node 24, Bun and Playwright Chromium available.

```sh
node website/docs-app/scripts/audit-report.mts
cd website
npm run typecheck && npm run assert && npm run build
cd docs-app
bun run build && bun run test:components && bun run test:responsive
cd ..
npm run test:brand
npm run test:visual:docker
```

Check the [desktop](tests/visual.spec.ts-snapshots/linux/visual.spec.ts-docs-index-dark-desktop.png) and [phone](tests/visual.spec.ts-snapshots/linux/visual.spec.ts-docs-index-light-mobile.png) views. Test a current guide, a proposed operation, a filtered matrix URL and a focused graph after reloading. The browser suite checks generated pages, search, local links, keyboard navigation and reduced motion. Keep marketing screenshots unchanged for a docs-only update.

For rollback, restore the previous docs sources, projection and matching visual baselines as one change. Rebuild both sites in order. The independent research records remain available for review.
