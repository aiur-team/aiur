# Sidebar usage meters (#8772)

Claude Design artifact: [Aiur Dashboard / Sidebar usage meters](https://claude.ai/design/p/5e62b9a9-39c1-4ca2-9a76-6dff123a088c?file=Sidebar+usage+meters.html)

The page is rendered from the build-home CSS and the `nav8772` usage fixture
(`src/test/fixtures/build_home/usage/nav8772.json`) at 1440 x 900, dark theme,
gruvbox palette.

| Image | Content |
| --- | --- |
| `design.png` | Export of the Claude Design page |
| `build-home-rail.png` | The PR's build-home rail with the same fixture, for comparison |

- **Bars take the full line.** Each meter bar spans the rail after the 16px logo
  column. The % left value and any login caption sit under the bar, joined by " · ".
- **API logos.** OpenRouter, OpenAI and Netlify rows show their own logos. These
  logos are in `USAGE_LOGOS` for usage meters only; they are not model filters or
  agent avatars.
- **No empty five-hour row.** When no read login reports a five-hour window, the
  provider shows only its weekly bars. A login with no reading stays `unknown`.
