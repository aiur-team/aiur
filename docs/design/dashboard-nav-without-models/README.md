# Dashboard nav without Models (#8771)

Claude Design artifact: [Aiur Dashboard / Nav without Models](https://claude.ai/design/p/5e62b9a9-39c1-4ca2-9a76-6dff123a088c?file=Nav+without+Models.html)

The page borrows the tokens and shell CSS of the `Aiur Dashboard.html` artifact.

| Image | Content |
| --- | --- |
| `design.png` | Export of the Claude Design page: the side nav before and after |
| `build-home.png` | The side nav of the PR's build-home at 1440 x 900 (`/build-fixture/live`), for comparison |

- The Models entry leaves the side nav. Build, Commands, Analytics, Experiments
  and Streamdeck keep their order and icons.
- The retired `/models` URL redirects to `/` (Build).
- Provider usage stays in the Build usage strip and the sidebar meters.
- No aiur-style component is added; the change removes one nav entry.
