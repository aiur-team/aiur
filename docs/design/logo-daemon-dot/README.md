# Live daemon: a dot beside the logo (#8771)

Claude Design artifact: [Aiur Dashboard / Logo daemon dot](https://claude.ai/design/p/5e62b9a9-39c1-4ca2-9a76-6dff123a088c?file=Logo+daemon+dot.html)

The page borrows the tokens and shell CSS of the `Aiur Dashboard.html` artifact.
The dot uses the PR's `.aiur-shell__daemon-dot` rule from `packages/aiur-style`
(`--aiur-color-good` with a 3px `--aiur-color-good-soft` ring).

| Image | Content |
| --- | --- |
| `design.png` | Export of the Claude Design page: live, live with a held source, unreachable |
| `build-home.png` | The PR's build-home header and Build footer at 1440 x 900 (`/build-fixture/live`): live (top), then after the socket drops (bottom) |

- **Live.** A green dot sits after the logo; its title gives the full reading.
  The Build footer drops "Daemon live" and keeps only the legend.
- **Live, a source held.** The dot stays; the footer keeps the muted held note.
- **Unreachable, offline, stale or unknown.** The dot goes out and the footer
  keeps its label, for example the red "Daemon unreachable".
- The header "Offline" pill and the Home and Reload buttons in `build-home.png`
  are the existing disconnected-socket UI; this change does not touch them.
