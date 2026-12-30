# Aiur homepage

Aiur stands for **AI Unit Runtime**. The [homepage](index.html) at `/` shows one factory scene, one directory with all 48 components and two prompts to copy into an agent. [Docs](docs-app/) explain each proposal. Current installation instructions and supported skills stay in [Quick start](https://aiur.team/docs/guide/quick-start) and [Skills](https://aiur.team/docs/skills). Both prompts point to the public site. [The agent guide](public/llms.txt) covers workflow advice and links to the donor’s setup choices.

## First screen

- [The entry point](src/home.ts) initializes the theme, navigation and animation before loading the directory. If the directory fails, visitors can still open Docs, change themes and control motion.
- In [the scene](src/home/scene.js), the train carries text, voice notes and image attachments. Two gateways represent computers coming online. Cranes illustrate agents. A ticket can move between providers. A model mark on a crane illustrates an example, without imposing routing policy. Draw the mark above the base link and behind the moving forearm.
- The [six buildings](src/home/stations.js) on each gateway share their order with the guide. Request, Skills, Intake, Runner, Tests and Analytics supply the category icons for Message, Integrate, Plan, Orchestrate, Ship and Measure. Select a building or a component in the ticket tour to read its card below. The stage controls still move the camera. Real tasks can skip unnecessary stops.
- **Follow a ticket** takes the next inbound load. Each new click selects one of [ten examples](src/home/journeys.js). Replay keeps that example. Keep the original input icon through Ingest. The [model](src/home/app-art.js) grows during the next four stops. Measure observes the finished product. The crane uses the height of the actual model. The [storyboard notes](STORYBOARDS.md) explain how the illustrations differ from execution.
- [The stage meters](src/home/ticket-progress.js) count work, including time spent on each component. Travel to Ingest earns no progress. Each stage contributes one sixth. The overall counter stops at 99% until the crane sets the product on the train. Show Delivered and 100% together at that moment. Between buildings the belt keeps moving. Inside a building the [tour](src/home/follow.js) slows down to let readers follow the names. Pause, seek with the arrows or close with Escape. Reduced motion starts at the first stop.
- [Factory playback](src/home/factory.js) uses one clock and one camera for two SVG layers. The platform and its shadow sit behind the moving parts. Keep the shadow off the moving layer so a pinch zoom does not blur the whole scene on every frame. Pause it when the scene is offscreen, the tab is hidden or the visitor requests less motion. Keep the still view understandable, the two embedded [gateway drawings](public/images/gateway.svg) independently addressable and the text description on the parent image. [The local gateway preview](review/gateway/index.html) exercises the same asset with Offline, Online and Loop controls.
- [Projects](src/home/projects.js) define the products, routes and input symbols. [Movement](src/home/yard-motion.js) drives the train, stations, switches and loads. Check physical handoffs with [the factory checks](scripts/check-factory.mjs). Keep component badges consistent with the directory icons. Heroicons and Lobe Icons notices ship in `public/`. Brand sources are in [model marks](src/home/model-marks.js).

## Browse and select

[The circle and stack](src/home/atlas.js) use the same directory. The [Aiur package](../docs/spec/aiur.md) sits at the center and above the stack. Its [spectrum](src/home/spectrum.css) spans the six categories. The six sectors correspond to Plan, Orchestrate, Ship, Measure, Message and Integrate. Distance from the centre shows [five levels of determinism](src/home/balance.js), from agent judgment to code. Categories run clockwise from red to indigo. The five violet labels gain contrast toward Code. Lines show [examples of one component using another](scripts/product-links.mjs). They describe a capability in a particular operation. Standalone use can need less. Filtering a category keeps its outgoing lines faint until you inspect one component. A soft glow offers one starting point per category. Keep all 48 names visible in their usual positions. Filters emphasize the matches and limit the card sequence.

- The [Determinism menu](src/home/level-picker.js) sits beside the category filters. In the menu, arrows or the first letter of a level move the highlight. Enter or Space applies the choice. Escape leaves the current filter in place. The ring labels apply the same filter directly. Use [Docs](docs-app/) for text search.
- Combine a category with a level. Each X clears just that filter. **All** and **Clear filters** reset both. On the map, arrow keys move between matching components. Hovering a dot fills its matching tile and turns its icon white. Related tiles keep their tint.
- Keep the title clear. The stack shows an example on hover or keyboard focus. On narrow screens, put each layer name in its top border so icons and names can use the full row. Label the map’s arrow vertically.
- Choose a stack item or circle point to open [its card](src/home/directory.js). Keep the filters with the circle. The stack [contracts to icons](src/home/stack-transition.js) above the card. On narrow screens place the filters above the circle and the stack below it. The selected icon has a white glyph on its category color. A one-pixel rim fades along the sides of the glass card.
- Pinning a point keeps its icon and name visible. A tap can bring the card title into view while keeping the point reachable. Tap the pin again for its connections. Connected points stay small. Hover or focus the selection or a connected point to see that component’s dependencies and dependents. The preview leaves the selection and lines in place. Other points show a name. Click any point, even a dimmed one, to switch components.
- Switching clears only incompatible filters. Lines run from caller to supplier. For example, CLI can start a run, check a revision or enqueue a merge. Each link names the operation on hover and in its accessible description. The [relationship tables](src/home/atlas-hints.js) and card use [the same edges](src/home/dependencies.js).
- **Previous component** and **Next component** follow the stack order. Start with Aiur, read Interfaces across, then visit each work stage and the lower rows. For example, Build goes from Runner through Workspaces and Sandbox to Artifacts. Filters skip dimmed components. Wrap at either end and hide both arrows for a single match.
- The compact stack is the only icon selector above the card. Use the left and right keys in the paging controls. Focus stays on the controls while the card slides. Follow a dependency as one step. Both cards and the frame height use the same 400 ms transition. With reduced motion, switch immediately. On Back, restore the former filters before locating the return target.
- For a long relationship preview, scroll inside the table by wheel, swipe or the arrow at its edge. On touch, tap the pinned icon again to inspect its relationships. At the end, the arrow returns to the top.
- Close with the card’s X or Escape to return to the same filters and icons. Focus returns to the control that opened the card. Clicking the blank center of the map or outside the directory dismisses the selection. Hovering over a compact icon reveals its name. Selecting it switches cards. Changing a filter restores the labelled stack. Animate opening and closing smoothly and respect reduced motion. Keep [background icons](src/home/backdrop.js) softly blurred behind the [glass card](src/home/families.css).
- Lead with one sentence that names the main actions and result. Use one reviewed summary, three **Features** and one diagram per group. Show each planned provider once. Its accessible description names the operations it supports. A group has one rating. Average the member ratings and round once, with halves up. Keep the resulting ring and angle order during filtering. The guide retains individual ratings and V1 status. Explain handoffs, permissions and caller responsibilities in the guide.
- Show proposed Skill, CLI and Library entry points as separate labels above the commands or exported function names. Under Interfaces, pills identify other ways to reach the component, such as Dashboard or Embed. Omit absent fields.
- The Models card brings model and account choice, token priority and Smart allocation together. Keep `/aiur-login` and its optional account and transfer procedures in the Models guide. Starting a chat needs neither transfer skill.
- Pair the summary and proposed interfaces with three concise features and the [compact diagram](src/home/component-diagram.js). Inputs enter on the left, activity sits below the component and results leave on the right. Show events above only when they have a recipient. For Agent Runner, a prompt enters from the left. A progress bar marks events flowing up to the calling app. Reserve the pulse icon for Run Telemetry. Three arrows on the right distinguish output, summary and exit status. Explain the limits and recovery controls in the guide. Keep skill invocations and CLI examples distinct. Only show interfaces and commands declared in the reviewed plan.
- Put the diagram beside the summary when space permits. Let entry points and connection lists use the full width beneath both. Allow the busier direction more room. Keep the title, category and determinism together when space allows. Align the paging controls between cards. Show **Dependencies** and **Dependents** in full without a dropdown. Let additional tags wrap when necessary. Keep narrow cards readable without clipping or an inner scroll area.
- Each card has one **Read more** link at the bottom right under the diagram. A group with multiple tools opens the group in Docs. A single tool or a saved link to a secondary tool opens its individual guide. Keep the same overview on the homepage with no tool picker. The guide gives an example, configuration and recovery steps. Links inside **Follow a ticket** still lead directly to the relevant component guides.
- The workflow prompt in **Use Aiur** stays independent of the selected component. Render both prompts in the page HTML so a missing directory response never hides the primary invitation. Each invitation has a copy icon. **Read more** opens All components. Keep site navigation in the header. Respect the operating system’s reduced-motion setting.

| Bookmark | Destination |
| --- | --- |
| `/?category=ship&level=5#components` | Code-level components in Ship |
| `/#component/request` or `/#component/group-commands` | Request card |
| `/#component/group-providers`, `/#component/login-profiles` or `/#component/model-registry` | Models card |
| `/?try=group-workflow#example` | Workflows card |
| `/#component/voice-conversation` | Voice card and grouped Voice guide |
| `/#component/speech-synthesis` | Voice card with a link to the Speech Synthesis guide |
| `/#stack` | Legacy bookmark for the combined Components section |
| `/#factory-tour` or `/#lifecycle` | Top of the factory |
| `/#workflows` or `/#parallel-work` | [Workflow guide](docs-app/v1/verification.md) or its section on converging work |
| `/#compare` | [Documented factory comparison](docs-app/v1/benchmark.md#compare-documented-behavior) |

## Factory stack

[The stack](src/home/factory-stack.js) shows where components participate in work. Interfaces span the top. Read from Understand to Ship across the center, or downward on a phone. Two panels group the shared layers. Coordination and Resources share a frame, as do Optimization and Shared services. A project can use one step alone.

- Hover or focus to trace one [example](src/home/stack-groups.js). Select to keep it highlighted and open a card. Select the same item again, close the card or press Escape to release it.
- Use Tab to move between groups. Arrow keys, Home and End move within one group. Each component appears once. An item outside the current filter clears only the filters that exclude it.
- The colors come from the directory. The lines show collaboration in one possible workflow. The circle is the place to check build prerequisites.
- When adding a group, choose one primary role and list its example partners. [The checker](scripts/check-stack.mjs) verifies completeness and checks that example partners exist.

## Update the sources

The V1 plan preserves all 78 specifications. BO-70 and BO-71 are on hold. Keep them out of the public directory, dependency map, stack and component guides until the hold is explicitly lifted. A bookmark for an unpublished component opens the directory.

The [catalog map](../docs/research/2026-12-15-aiur-v1-component-review/implementation/integration/groups.json) defines the names, members and combined cards. [Review the mapping](review/GROUPS.md) before changing it. The planner keeps the packaging decisions.

Regenerate `public/directory.json` from the [reviewed V1 snapshot](DOCUMENTATION.md#publish-a-v1-change). Keep IDs in sync with [the reviewed guide data](../docs/research/2026-12-15-aiur-v1-component-review/implementation/guides/), [glyphs](src/home/glyphs.js) and the component guides. Keep proposal labels until availability is verified. [The homepage checker](scripts/check-homepage.mjs) compares the projection and prerequisites with the plan. The [research library](../docs/research/2026-12-15-aiur-v1-component-review/library/) runs separately.

[The comparison in Docs](docs-app/components/Comparison.vue) uses the four [pinned projects](src/home/factories.js) and [feature sources](src/home/compare.js). Verify every linked line range when changing a pin. The table compares documented behavior. Claims about speed and cost need independent measurements.

Keep the original ten product stories as offline references. The [first stories](src/home/stories.js) show a three-model handoff, linked tickets and a DeFi design with synthetic balances. [Web examples](src/home/stories-middle.js) cover marketing, commerce, export review and two repositories. [The last stories](src/home/stories-last.js) cover offline audio, merge-batch bisection and a missed dashboard event. Keep both approval and correction paths coherent. The stories stay outside the public bundle.

## Verify changes

Follow [the website checks](DOCUMENTATION.md#check-a-change) and build both the homepage and Docs in that order before testing navigation. From `website/` run the focused checks.

```sh
node scripts/check-homepage.mjs
node scripts/check-factory.mjs
npx playwright test --project=brand tests/homepage.spec.ts tests/catalog-card.spec.ts tests/catalog-selection.spec.ts tests/atlas.spec.ts tests/catalog-stack-navigation.spec.ts tests/factory-stack.spec.ts tests/factory-motion.spec.ts tests/ticket-follow.spec.ts tests/ticket-products.spec.ts
```

Check the complete circle at desktop widths, category changes on both desktop and phone, keyboard focus after closing the article, Back, light and dark themes, and reduced motion. The browser tests load the gateway preview from local files. Only the SVG needs a public URL.

### Measure mobile zoom

Save a previous build of `website/dist` outside the repository, then rebuild the homepage. From `website/` run the [local comparison](scripts/measure-factory.mjs) on an otherwise idle machine with the Playwright Chromium browser installed.

```sh
REPEATS=2 ZOOMS=1,2,3,4 node scripts/measure-factory.mjs /path/to/previous/dist
```

Each pass opens a fresh mobile page at 466 × 678 CSS pixels and 3× pixel density. The script waits for the belt to move, pinches around the factory, checks the actual zoom and counts changes in belt position for five seconds. Compare updates per second and the 95th percentile gap between updates for the overview and Follow a ticket separately. The second pass reverses build order.

Two local trials in Chromium 149.0.7827.55 with four CPU cores available gave these ranges in **belt updates per second**. The two builds used the same component directory. The earlier build at `77ed4fed` applied the shadow to the moving scene. Build `1a57fb64` separated the platform and removed the 40 Hz timing limit.

| Zoom | Overview before | Overview after | Follow before | Follow after |
| --- | ---: | ---: | ---: | ---: |
| 1× | 4.7–9 | 28.4–32.5 | 22–28.5 | 42–43.9 |
| 2× | 3.6 | 24.5–32.7 | 18.4–19 | 36–39.5 |
| 3× | 1.7–1.8 | 23.9–24.9 | 9.9–15.6 | 29–34.2 |
| 4× | 1.1–1.3 | 17.5–22.3 | 10.1–13 | 20.3 |

At 3× zoom the 95th percentile gap between overview updates fell from 822–898 ms to 63–66 ms. During Follow it fell from 100–171 ms to 47–52 ms.

The numbers describe scene updates in headless Chromium. Check sharpness, motion and frame delivery on a phone before claiming a device frame rate. Keep timing out of the CI gate. The [playback test](tests/factory-motion.spec.ts) advances a controlled clock to detect skipped updates and misaligned layers.

For the gesture itself, compare the overview while zooming in and out.

```sh
PINCH=1 REPEATS=2 node scripts/measure-factory.mjs /path/to/previous/dist
```

The script checks `visualViewport.scale` at 2×, 3.5×, 5×, 2.5×, 1.5× and 1×. The sample includes 420 ms after each gesture. Across two passes with the same browser and device settings, the 95th percentile gap fell from 1,019–1,493 ms on `77ed4fed` to 295–299 ms on `33c281cf`. Belt updates rose from 1.9–2.6 to 13.7–14.6 per second.

Keep the static SVG shadow. A CSS box shadow slowed both comparisons at 1× and gave mixed results at 3×. On short landscape screens, also check that the camera stays beside the active step as the ticket advances from the first station to the last.

## Updates

[Updates](../docs/spec/updates.md) is a planned Integrate component. Show the provider change, the impact check and the choice between a routine draft and an owner decision. Keep it in the regular component directory with a planned skill and read-only CLI. Opening a page cannot start a job or a provider check.

## Donate

Pair **Use Aiur** with **Build Aiur**. Stack them in that order on phones. One large **Read more** button opens All components. Both homepage prompts share a [copy control](src/prompt.js) with a selectable fallback.

The short [Build Aiur prompt](donate/prompt.json) targets [Donate in the directory](docs-app/donate.md). Keep the same card and [copyable prompt](docs-app/components/DonatePrompt.vue) for direct visits and in-page selection. Only Donate offers a local setup path. The [donor instructions](public/donate/agent.md) explain the settings before any work. Keep the Markdown ASCII-safe for plain-text hosts. Agents can discover it through the alternate link and `llms.txt`. GitHub offers control eligibility and priority. The former `/donate` address redirects to the guide.
