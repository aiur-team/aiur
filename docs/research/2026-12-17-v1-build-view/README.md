# V1 build view layout

The layout of the Build tab from the December 17 V1 review page, for reuse in a public build site. The review tab, saved answers, notes and page connections are not included. Text and tickets come from the public [order](../2026-12-15-aiur-v1-component-review/implementation/launch/order.json) and [graph](../2026-12-15-aiur-v1-component-review/implementation/graph.json).

- **Run it.** Serve `docs/research` with any static server and open `/2026-12-17-v1-build-view/`.
- **Progress.** Fill `STATE` from GitHub issue state. Until then the page says the status is not loaded.
- **Changed from the original.** It reads the current order and prerequisites, and replaces the fixed zero progress. There is no drawn dependency graph. The [drawn version](https://github.com/aiur-team/aiur/blob/main/docs/research/2026-12-07-replaceable-core/vendored/index.html) is an earlier page on `main`.
